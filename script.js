// Import config values - Adjusted for direct API usage and proxy fallback
import {
    SONAUTO_API_BASE_URL, PROXY_URL, PROXY_URLS, // Added PROXY_URLS
    DEFAULT_PROMPT_STRENGTH, POLLING_INTERVAL_MS, MAX_POLLING_ATTEMPTS,
    DEFAULT_NUM_SONGS, DEFAULT_OUTPUT_FORMAT, GALLERY_TITLE, GALLERY_MAX_DISPLAY,
    /* GALLERY_SORT_NEWEST_FIRST - this is handled by the select value */
    GALLERY_ENABLE_DETAILED_VIEW, DETAILED_VIEW_HEIGHT,
    DETAILED_VIEW_WIDTH, MODAL_OVERLAY_BACKGROUND, MODAL_CONTENT_BORDER_RADIUS,
    MODAL_CLOSE_BUTTON_SIZE, MODAL_ANIMATION_DURATION, ATTRIBUTION_TEXT, ATTRIBUTION_BACKGROUND_COLOR,
    ATTRIBUTION_TEXT_COLOR, ATTRIBUTION_FONT_SIZE, ATTRIBUTION_PADDING, ATTRIBUTION_BORDER_RADIUS,
    ATTRIBUTION_LOGO_WIDTH, ATTRIBUTION_LOGO_MARGIN, ATTRIBUTION_BORDER_WIDTH, ATTRIBUTION_BORDER_COLOR,
    ATTRIBUTION_TOP_POSITION, ATTRIBUTION_RIGHT_POSITION, STORE_STATUS_HISTORY, MAX_STATUS_HISTORY,
    STORE_PROMPT_DATA, PROMPT_DATA_FIELDS, ENABLE_TASK_STORAGE, MAX_TASK_STORAGE,
    DEFAULT_TAGS, GENERATION_PARAM_PRIORITY, MAX_CONTENT_PARAMS, GALLERY_LOADING_TEXT, GALLERY_EMPTY_TEXT,
    MAX_UPLOAD_SIZE_MB // Import max upload size
} from './config.js';

// --- DOM Elements ---
const apiKeyInput = document.getElementById('api-key');
const tabButtons = document.querySelectorAll('.tab-button');
const tabContents = document.querySelectorAll('.tab-content');

const generateForm = document.getElementById('generate-form');
const generateResponseOutput = document.getElementById('generate-response').querySelector('code');
const generateSubmitButton = generateForm.querySelector('button[type="submit"]');

const extendForm = document.getElementById('extend-form');
const extendAudioSourceSelect = document.getElementById('extend-audio-source');
const extendAudioUrlGroup = document.getElementById('extend-audio-url-group');
const extendAudioUploadGroup = document.getElementById('extend-audio-upload-group');
const extendResponseOutput = document.getElementById('extend-response').querySelector('code');
const extendSubmitButton = extendForm.querySelector('button[type="submit"]');

const inpaintForm = document.getElementById('inpaint-form');
const inpaintAudioSourceSelect = document.getElementById('inpaint-audio-source');
const inpaintAudioUrlGroup = document.getElementById('inpaint-audio-url-group');
const inpaintAudioUploadGroup = document.getElementById('inpaint-audio-upload-group');
const inpaintResponseOutput = document.getElementById('inpaint-response').querySelector('code');
const inpaintSubmitButton = inpaintForm.querySelector('button[type="submit"]');

const statusForm = document.getElementById('status-form');
const statusResponseOutput = document.getElementById('status-response').querySelector('code');
const statusUpdatesDiv = document.getElementById('status-updates');
const songLinksDiv = document.getElementById('song-links');
const statusTaskIdInput = document.getElementById('status-task-id');
const statusSubmitButton = statusForm.querySelector('button[type="submit"]');

const galleryContainer = document.getElementById('gallery-songs');
const galleryTitle = document.getElementById('gallery-title');
const galleryRefreshButton = document.getElementById('gallery-refresh');
const gallerySortSelect = document.getElementById('gallery-sort');

// --- State Variables ---
// In-memory storage for task data and generated songs
const taskData = {}; // { taskId: { type, status_history, prompt_data, latest_api_response, pollAttempts, intervalId } }
const generatedSongs = []; // Array of successful song objects { id, title, audio_url, tags, prompt, lyrics, created_at, task_id, status_history, prompt_data }
const activePolls = {}; // { taskId: { intervalId, attempts } }
let lastSuccessfulProxyIndex = -1; // Index of the last proxy that worked, -1 for direct or none worked

// --- Helper Functions ---
function getApiKey() {
    const key = apiKeyInput.value.trim();
    if (!key) {
        return null;
    }
    return key.startsWith('Bearer ') ? key : `Bearer ${key}`;
}

function displayResponse(outputElement, data) {
    outputElement.textContent = JSON.stringify(data, null, 2);
}

function displayError(outputElement, errorData, isApiError = false) {
    console.error("Error:", errorData);
    let message = 'An unknown error occurred.';
    let detail = '';

    if (errorData instanceof Error) { 
        message = errorData.message;
    } else if (typeof errorData === 'object' && errorData !== null) { 
        message = errorData.message || errorData.error || 'API Error';
        if (errorData.detail) {
            if (Array.isArray(errorData.detail) && errorData.detail.length > 0 && errorData.detail[0]?.loc) {
                 try {
                     detail = errorData.detail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
                 } catch (e) { detail = JSON.stringify(errorData.detail); }
            } else if (typeof errorData.detail === 'string') {
                 try {
                     const nestedDetail = JSON.parse(errorData.detail);
                     if (Array.isArray(nestedDetail) && nestedDetail[0]?.loc) {
                         detail = nestedDetail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
                     } else {
                        detail = JSON.stringify(nestedDetail, null, 2); 
                     }
                 } catch (e) {
                     detail = errorData.detail; 
                 }
            } else {
                 detail = JSON.stringify(errorData.detail);
            }
        } else if (errorData.statusCode) {
            detail = `Status Code: ${errorData.statusCode}`;
        }
    } else if (typeof errorData === 'string') { 
        message = errorData;
    }

    outputElement.textContent = `Error: ${message}${detail ? `\nDetail:\n${detail}` : ''}`;
}


function parseTags(tagsString) {
    return tagsString.split(',').map(tag => tag.trim()).filter(tag => tag);
}

async function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        if (!file) {
            return reject(new Error("No file selected."));
        }

        const fileSizeMB = file.size / (1024 * 1024);
        if (fileSizeMB > MAX_UPLOAD_SIZE_MB) {
            return reject(new Error(`File size (${fileSizeMB.toFixed(1)}MB) exceeds the ${MAX_UPLOAD_SIZE_MB}MB limit.`));
        }

        const reader = new FileReader();
        reader.onload = () => {
            const base64String = reader.result?.split(',')[1];
            if (!base64String) {
                 reject(new Error("Could not read file content as Base64."));
                 return;
            }
            const base64SizeMB = (base64String.length * 0.75) / (1024 * 1024);
             if (base64SizeMB > MAX_UPLOAD_SIZE_MB) {
                 reject(new Error(`Encoded file size (${base64SizeMB.toFixed(1)}MB) exceeds the ${MAX_UPLOAD_SIZE_MB}MB limit.`));
                 return;
             }
            resolve(base64String);
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(file);
    });
}

function setFormEnabled(formElement, isEnabled) {
    const button = formElement.querySelector('button[type="submit"]');
    if (button) {
        button.disabled = !isEnabled;
        button.textContent = isEnabled ? button.dataset.originalText || 'Submit' : 'Processing...';
         if (isEnabled && !button.dataset.originalText) {
            button.dataset.originalText = button.textContent;
         }
    }
}

// --- Gallery Functions (In-Memory) ---
function renderGallery() {
    galleryTitle.textContent = GALLERY_TITLE; 

    if (generatedSongs.length === 0) {
        galleryContainer.innerHTML = `<div class="gallery-loading">${GALLERY_EMPTY_TEXT}</div>`;
        return;
    }

    let sortedSongs = [...generatedSongs];

    const sortOption = gallerySortSelect.value;
    if (sortOption === 'newest') {
        sortedSongs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else if (sortOption === 'oldest') {
        sortedSongs.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    }

    sortedSongs = sortedSongs.slice(0, GALLERY_MAX_DISPLAY);

    galleryContainer.innerHTML = '';

    sortedSongs.forEach(song => {
        const songCard = document.createElement('div');
        songCard.className = 'song-card';
        songCard.dataset.taskId = song.task_id; 

        const title = document.createElement('div');
        title.className = 'song-card-title';
        let displayTitle = 'Untitled Song';
        if (song.prompt_data?.prompt) {
            displayTitle = song.prompt_data.prompt.substring(0, 50) + (song.prompt_data.prompt.length > 50 ? '...' : '');
        } else if (song.prompt_data?.lyrics) {
            displayTitle = song.prompt_data.lyrics.substring(0, 50) + (song.prompt_data.lyrics.length > 50 ? '...' : '');
        } else if (song.tags?.length > 0) {
            displayTitle = song.tags.slice(0, 3).join(', ');
        } else {
             displayTitle = `Generated Song ${song.task_id.substring(0, 6)}`;
        }
        title.textContent = displayTitle;
        title.title = song.prompt_data?.prompt || song.prompt_data?.lyrics || displayTitle; 

        const info = document.createElement('div');
        info.className = 'song-card-info';
        const creationDate = song.created_at ? new Date(song.created_at).toLocaleDateString() : 'Unknown date';
        info.textContent = `Generated on ${creationDate}`;

        const tagsContainer = document.createElement('div');
        tagsContainer.className = 'song-card-tags';
        if (song.tags && song.tags.length > 0) {
            song.tags.slice(0, 5).forEach(tag => { 
                const tagSpan = document.createElement('span');
                tagSpan.className = 'song-card-tag';
                tagSpan.textContent = tag;
                tagsContainer.appendChild(tagSpan);
            });
        }

        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = song.audio_url;
        audio.preload = 'metadata'; 

        const controls = document.createElement('div');
        controls.className = 'song-card-controls';
        
        songCard.appendChild(title);
        songCard.appendChild(info);
        songCard.appendChild(tagsContainer);
        songCard.appendChild(audio);
        songCard.appendChild(controls);

        if (GALLERY_ENABLE_DETAILED_VIEW) {
            songCard.addEventListener('click', (e) => {
                if (e.target.closest('audio')) {
                    return;
                }
                const fullSongData = generatedSongs.find(s => s.task_id === song.task_id);
                if (fullSongData) {
                    showSongDetails(fullSongData);
                } else {
                    console.warn("Could not find full song data for task ID:", song.task_id);
                    showSongDetails(song);
                }
            });
             songCard.style.cursor = 'pointer'; 
        }


        galleryContainer.appendChild(songCard);
    });
}

// --- Detailed View Modal ---
function initDetailedView() {
    if (!GALLERY_ENABLE_DETAILED_VIEW || document.getElementById('song-detail-modal')) {
        return; 
    }

    const modalOverlay = document.createElement('div');
    modalOverlay.className = 'modal-overlay';
    modalOverlay.id = 'song-detail-modal';
    modalOverlay.style.backgroundColor = MODAL_OVERLAY_BACKGROUND;
    modalOverlay.style.transition = `opacity ${MODAL_ANIMATION_DURATION}ms ease, visibility ${MODAL_ANIMATION_DURATION}ms ease`;


    const modalContent = document.createElement('div');
    modalContent.className = 'modal-content';
    modalContent.style.width = `${DETAILED_VIEW_WIDTH}px`;
    modalContent.style.maxHeight = `${DETAILED_VIEW_HEIGHT}px`;
    modalContent.style.borderRadius = `${MODAL_CONTENT_BORDER_RADIUS}px`;
    

    const closeButton = document.createElement('button');
    closeButton.className = 'modal-close';
    closeButton.innerHTML = '&times;'; 
    closeButton.style.fontSize = `${MODAL_CLOSE_BUTTON_SIZE}px`;
    closeButton.setAttribute('aria-label', 'Close song details');
    closeButton.addEventListener('click', () => modalOverlay.classList.remove('active'));

    const songDetailsContainer = document.createElement('div');
    songDetailsContainer.id = 'song-details-container';

    modalContent.appendChild(closeButton);
    modalContent.appendChild(songDetailsContainer);
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);

    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) {
            modalOverlay.classList.remove('active');
        }
    });

    document.addEventListener('keydown', (e) => {
         if (e.key === 'Escape' && modalOverlay.classList.contains('active')) {
             modalOverlay.classList.remove('active');
         }
     });
}

function showSongDetails(song) {
    if (!GALLERY_ENABLE_DETAILED_VIEW) return;

    const modal = document.getElementById('song-detail-modal');
    const container = document.getElementById('song-details-container');
    if (!modal || !container) {
        console.error("Detailed view modal elements not found.");
        initDetailedView(); 
        modal = document.getElementById('song-detail-modal');
        container = document.getElementById('song-details-container');
        if (!modal || !container) return; 
    }

    container.innerHTML = ''; 

    const header = document.createElement('div');
    header.className = 'song-details-header';

    const title = document.createElement('h2');
    title.className = 'song-details-title';
    let modalTitle = song.prompt_data?.prompt || song.prompt_data?.lyrics || (song.tags?.join(', ')) || 'Untitled Song';
    title.textContent = modalTitle;


    const meta = document.createElement('div');
    meta.className = 'song-details-meta';
    const creationDate = song.created_at ? new Date(song.created_at).toLocaleString() : 'Unknown date/time';
    meta.innerHTML = `<span>Generated on ${creationDate}</span>`;

    header.appendChild(title);
    header.appendChild(meta);

    const audio = document.createElement('audio');
    audio.className = 'song-details-audio';
    audio.controls = true;
    audio.src = song.audio_url;

    let promptSection = '';
    if (song.prompt_data?.prompt) {
        promptSection = `
            <div class="song-details-section">
                <h3>Prompt Used</h3>
                <div class="song-details-prompt">${song.prompt_data.prompt}</div>
            </div>
        `;
    }

    let tagsHtml = '';
    if (song.tags && song.tags.length > 0) {
        tagsHtml = '<div class="song-details-tags">';
        song.tags.forEach(tag => {
            tagsHtml += `<span class="song-details-tag">${tag}</span>`;
        });
        tagsHtml += '</div>';
    } else if (song.prompt_data?.tags && song.prompt_data.tags.length > 0) {
         tagsHtml = '<div class="song-details-tags">';
         song.prompt_data.tags.forEach(tag => {
             tagsHtml += `<span class="song-details-tag">${tag}</span>`;
         });
         tagsHtml += '</div>';
    }
     else {
        tagsHtml = '<p>No tags specified.</p>';
    }


    let lyricsSection = '';
    const lyricsContent = song.lyrics || song.prompt_data?.lyrics;
     if (lyricsContent && lyricsContent.trim()) {
        lyricsSection = `
            <div class="song-details-section">
                <h3>Lyrics</h3>
                <div class="song-details-lyrics">${lyricsContent.replace(/\n/g, '<br>')}</div>
            </div>
        `;
    }

    let statusHistorySection = '';
    const taskHistory = taskData[song.task_id]?.status_history || song.status_history || [];
    if (taskHistory.length > 0) {
        let statusHtml = '<div class="song-details-status-history">';
        taskHistory.slice().reverse().forEach(status => {
            const timestamp = status.timestamp ? new Date(status.timestamp).toLocaleString() : 'Unknown time';
            let statusText = status.status;
            if (status.status === 'FAILURE' && status.error_message) {
                statusText += ` - ${status.error_message}`;
            } else if (status.status === 'TIMEOUT') {
                 statusText += ` - ${status.error_message || 'Polling timed out.'}`;
            }
            statusHtml += `<div class="status-item status-${status.status.replace(/ /g, '_')}">
                <span class="status-timestamp">${timestamp}</span>
                <span class="status-text">${statusText}</span>
            </div>`;
        });
        statusHtml += '</div>';
        statusHistorySection = `
            <div class="song-details-section">
                <h3>Generation History</h3>
                ${statusHtml}
            </div>
        `;
    }

    let promptDataSection = '';
    const promptData = taskData[song.task_id]?.prompt_data || song.prompt_data;
    if (promptData && Object.keys(promptData).length > 0) {
        const displayData = { ...promptData };
        if (displayData.audio_base64) displayData.audio_base64 = '<omitted>';

        promptDataSection = `
            <div class="song-details-section">
                <h3>Generation Parameters (Initial Request)</h3>
                <pre class="song-details-prompt-data">${JSON.stringify(displayData, null, 2)}</pre>
            </div>
        `;
    }

    let finalParamsSection = '';
    const finalApiResponse = taskData[song.task_id]?.latest_api_response;
    if (finalApiResponse && finalApiResponse.status === 'SUCCESS') {
         const finalParams = {
             lyrics: finalApiResponse.lyrics,
             prompt: finalApiResponse.prompt,
             tags: finalApiResponse.tags,
             seed: finalApiResponse.seed,
             prompt_strength: finalApiResponse.prompt_strength,
             inpaint_params: finalApiResponse.inpaint_params,
             extend_params: finalApiResponse.extend_params,
             output_format: finalApiResponse.output_format, 
             output_bit_rate: finalApiResponse.output_bit_rate 
         };
         Object.keys(finalParams).forEach(key => {
            if (finalParams[key] === null || finalParams[key] === undefined) delete finalParams[key];
         });

         if (Object.keys(finalParams).length > 0) {
             finalParamsSection = `
                <div class="song-details-section">
                    <h3>Generation Parameters (Final Result)</h3>
                    <pre class="song-details-prompt-data">${JSON.stringify(finalParams, null, 2)}</pre>
                </div>
             `;
         }
    }


    container.innerHTML = `
        ${header.outerHTML}
        ${audio.outerHTML}
        ${promptSection}
        <div class="song-details-section">
            <h3>Tags</h3>
            ${tagsHtml}
        </div>
        ${lyricsSection}
        ${promptDataSection}
        ${finalParamsSection}
        ${statusHistorySection}
        <div class="song-details-section">
            <h3>Task ID</h3>
            <code>${song.task_id || 'Not available'}</code>
        </div>
    `;

    modal.classList.add('active');
}


// --- API Call Function ---
async function callSonautoApi(endpoint, method = 'GET', payload = null) {
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("API Key is missing. Please enter it in the Authentication section.");
        throw new Error("API Key is missing.");
    }

    const urlsToTry = [];
    const sonautoDirectUrl = `${SONAUTO_API_BASE_URL}${endpoint}`;

    if (lastSuccessfulProxyIndex !== -1 && PROXY_URLS && PROXY_URLS.length > lastSuccessfulProxyIndex) {
        const lastProxy = PROXY_URLS[lastSuccessfulProxyIndex];
        const separator = (lastProxy.includes('?') || lastProxy.endsWith('/')) ? '' : '/';
        const proxyBase = lastProxy.endsWith('?') ? lastProxy : `${lastProxy}${separator}`;
        urlsToTry.push(`${proxyBase}${SONAUTO_API_BASE_URL.replace(/^https?:\/\//, '')}${endpoint}`);
    }

    if (PROXY_URLS && Array.isArray(PROXY_URLS) && PROXY_URLS.length > 0) {
        PROXY_URLS.forEach((proxyUrl, index) => {
            if (index !== lastSuccessfulProxyIndex) {
                 const separator = (proxyUrl.includes('?') || proxyUrl.endsWith('/')) ? '' : '/';
                 const proxyBase = proxyUrl.endsWith('?') ? proxyUrl : `${proxyUrl}${separator}`;
                const target = `${proxyBase}${SONAUTO_API_BASE_URL.replace(/^https?:\/\//, '')}${endpoint}`;
                if (!urlsToTry.includes(target)) { 
                    urlsToTry.push(target);
                }
            }
        });
    } else if (PROXY_URL && typeof PROXY_URL === 'string' && PROXY_URL.trim() !== '') {
         const separator = (PROXY_URL.includes('?') || PROXY_URL.endsWith('/')) ? '' : '/';
         const proxyBase = PROXY_URL.endsWith('?') ? PROXY_URL : `${PROXY_URL}${separator}`;
         const target = `${proxyBase}${SONAUTO_API_BASE_URL.replace(/^https?:\/\//, '')}${endpoint}`;
         if (!urlsToTry.includes(target)) {
             urlsToTry.push(target);
         }
    }

    if (!urlsToTry.includes(sonautoDirectUrl)) {
        urlsToTry.push(sonautoDirectUrl);
    }

    console.log("Attempting API call via URLs:", urlsToTry);

    const options = {
        method: method,
        headers: {
            'Authorization': apiKey,
        },
    };
    if (payload && (method === 'POST' || method === 'PUT')) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(payload);
    }

    let lastError = null;

    for (let i = 0; i < urlsToTry.length; i++) {
        const currentUrl = urlsToTry[i];
        const isDirectCall = currentUrl === sonautoDirectUrl;
        const isProxy = !isDirectCall;
        const proxySourceIndex = isProxy ? PROXY_URLS.findIndex(pUrl => currentUrl.startsWith(pUrl.endsWith('?') ? pUrl : `${pUrl}${(pUrl.includes('?') || pUrl.endsWith('/')) ? '' : '/'}`)) : -1;


        console.log(`Attempting API: ${method} ${currentUrl} ${isDirectCall ? '(Direct)' : `(via Proxy ${proxySourceIndex !== -1 ? PROXY_URLS[proxySourceIndex] : 'Unknown Proxy'})`}`);

        try {
            const response = await fetch(currentUrl, options);

            if (!response.ok) {
                let errorBodyText = await response.text();
                 let errorDetail = errorBodyText;
                 try {
                     errorDetail = JSON.parse(errorBodyText); 
                 } catch (e) { /* Keep as text if not JSON */ }

                const statusError = {
                    message: `API request failed with status ${response.status} via ${currentUrl}`,
                    statusCode: response.status,
                    url: currentUrl,
                    detail: errorDetail
                };
                 console.warn(`Attempt failed for ${currentUrl}:`, statusError);
                 lastError = statusError; 
                 if (isDirectCall && response.status === 0) { 
                     console.error("Direct API call failed, likely due to CORS. Ensure the Sonauto API server allows requests from this origin or configure a CORS proxy in config.js.");
                 }
                continue; 
            }

            console.log(`API call successful via: ${currentUrl}`);
             if (isProxy) {
                 lastSuccessfulProxyIndex = proxySourceIndex !== -1 ? proxySourceIndex : (PROXY_URLS && PROXY_URLS.length > 0 ? 0 : -1); 
             } else {
                 lastSuccessfulProxyIndex = -1; 
             }


            const contentType = response.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                return await response.json();
            } else {
                 console.warn("API response was successful but not JSON. Content-Type:", contentType);
                 return await response.text();
             }

        } catch (error) { 
            console.warn(`Network error during fetch attempt for ${currentUrl}:`, error);
            lastError = {
                message: `Network error during fetch: ${error.message || 'Unknown network error'}`,
                url: currentUrl,
                detail: error 
            };
             if (isDirectCall && error.message.toLowerCase().includes('failed to fetch')) { 
                 console.error("Direct API call failed, likely due to CORS. Ensure the Sonauto API server allows requests from this origin or configure a CORS proxy in config.js.");
             }
            continue; 
        }
    }

    console.error("All API call attempts failed.");
    if (lastError) {
        throw lastError;
    } else {
         throw new Error("API call failed. No proxy or direct connection succeeded.");
    }
}


// --- Task Submission ---
async function submitTask(type, payload, outputElement, formElement) {
    setFormEnabled(formElement, false); 

    const endpointMap = {
        'generate': '/generations',
        'extend': '/generations/extend',
        'inpaint': '/generations/inpaint'
    };
    const endpoint = endpointMap[type];

    if (!endpoint) {
        displayError(outputElement, `Invalid task type: ${type}`);
        setFormEnabled(formElement, true);
        return;
    }

    try {
        const responseData = await callSonautoApi(endpoint, 'POST', payload);
        displayResponse(outputElement, responseData);

        if (responseData && responseData.task_id) {
            const taskId = responseData.task_id;
            statusTaskIdInput.value = taskId; 

            storeTaskData(taskId, type, payload);

            outputElement.textContent += `\n\nTask submitted successfully. Task ID: ${taskId}.\nPolling status...`;
            startStatusPolling(taskId); 
        } else {
             displayError(outputElement, { message: "API response did not include a task_id.", detail: responseData });
        }

    } catch (error) {
        displayError(outputElement, error, true); 
    } finally {
        setFormEnabled(formElement, true); 
    }
}

// --- Status Polling ---

function startStatusPolling(taskId) {
    if (!taskId) {
        console.error("Cannot start polling without a Task ID.");
        return;
    }
    if (activePolls[taskId]) {
        console.log(`Polling already active for task ${taskId}. Checking status immediately.`);
        checkStatus(taskId, true); 
        return;
    }

    console.log(`Starting status polling for task: ${taskId}`);

    activePolls[taskId] = {
        intervalId: null,
        attempts: 0
    };

    checkStatus(taskId);

    activePolls[taskId].intervalId = setInterval(() => {
        checkStatus(taskId);
    }, POLLING_INTERVAL_MS);
}

async function checkStatus(taskId, forceUpdateDisplay = false) {
    if (!activePolls[taskId] && !forceUpdateDisplay) { 
        console.warn(`checkStatus called for task ${taskId}, but polling is not active.`);
        return;
    }

    activePolls[taskId].attempts++;
    console.log(`Checking status for task ${taskId} (Attempt ${activePolls[taskId].attempts})`);

    try {
        const statusData = await callSonautoApi(`/generations/${taskId}`, 'GET');

        storeStatusUpdate(taskId, statusData);

        if (statusTaskIdInput.value === taskId || forceUpdateDisplay) {
            displayResponse(statusResponseOutput, statusData); 
            updateStatusDisplay(taskId); 
        }

        if (typeof statusData === 'object' && statusData !== null && (statusData.status === 'SUCCESS' || statusData.status === 'FAILURE')) {
            console.log(`Task ${taskId} reached final state: ${statusData.status}. Stopping polling.`);
            stopStatusPolling(taskId); 

            if (statusData.status === 'SUCCESS') {
                addSongToGallery(statusData, taskId);
            }
            return; 
        }

        if (activePolls[taskId] && activePolls[taskId].attempts >= MAX_POLLING_ATTEMPTS) {
             console.warn(`Task ${taskId} reached max polling attempts (${MAX_POLLING_ATTEMPTS}). Stopping polling.`);
             stopStatusPolling(taskId);
             storeStatusUpdate(taskId, { status: "TIMEOUT", timestamp: new Date().toISOString(), error_message: `Polling timed out after ${MAX_POLLING_ATTEMPTS} attempts.` });

             if (statusTaskIdInput.value === taskId) {
                 updateStatusDisplay(taskId); 
             }
        }

    } catch (error) {
        console.error(`Error checking status for task ${taskId}:`, error);
        if (statusTaskIdInput.value === taskId || forceUpdateDisplay) {
             displayError(statusResponseOutput, error, true); 
             statusUpdatesDiv.innerHTML = `<p class="status-FAILURE">Error fetching status updates: ${error.message || 'Unknown error'}. Check console for details.</p>`;
        }
        stopStatusPolling(taskId);
    }
}

function stopStatusPolling(taskId) {
    if (activePolls[taskId]) {
        clearInterval(activePolls[taskId].intervalId);
        delete activePolls[taskId];
        console.log(`Stopped status polling for task: ${taskId}`);
    }
}

// --- Update Status Display (Refactored to use stored taskData) ---
function updateStatusDisplay(taskId) {
    const localTask = taskData[taskId];
    if (!localTask) {
        if (statusTaskIdInput.value === taskId) {
            statusUpdatesDiv.innerHTML = `<p>Status history not available for this task in the current session.</p>`;
            songLinksDiv.innerHTML = '';
         }
        return;
    }

    const history = localTask.status_history || [];
    const latestApiResponse = localTask.latest_api_response || {}; 
    const currentStatus = latestApiResponse.status || (history.length > 0 ? history[history.length - 1].status : 'UNKNOWN');

    statusUpdatesDiv.innerHTML = ''; 
    if (history.length > 0) {
        history.slice().reverse().forEach(update => {
            const p = document.createElement('p');
            p.classList.add(`status-${update.status.replace(/ /g, '_')}`);
            const timestamp = update.timestamp ? new Date(update.timestamp).toLocaleString() : 'Unknown time';
            let statusText = `${timestamp}: ${update.status}`;
             if (update.status === 'FAILURE' && update.error_message) {
                 statusText += ` - ${update.error_message}`;
            } else if (update.status === 'TIMEOUT' && update.error_message) {
                 statusText += ` - ${update.error_message}`;
            }
            p.textContent = statusText;
            statusUpdatesDiv.appendChild(p);
        });
     } else {
         statusUpdatesDiv.innerHTML = `<p>No status updates received yet...</p>`;
     }

    songLinksDiv.innerHTML = ''; 
    if (currentStatus === 'SUCCESS' && latestApiResponse.song_paths && latestApiResponse.song_paths.length > 0) {
         latestApiResponse.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download/Play Song ${index + 1}`;
            a.target = '_blank'; 
            a.rel = 'noopener noreferrer';
            songLinksDiv.appendChild(a);
        });
    }
}

// --- Task Data Storage (In-Memory) ---
function storeTaskData(taskId, type, initialPayload) {
    if (!ENABLE_TASK_STORAGE) return;

    const promptData = {};
    if (STORE_PROMPT_DATA && initialPayload) {
        PROMPT_DATA_FIELDS.forEach(field => {
            if (initialPayload[field] !== undefined && initialPayload[field] !== null) {
                 if (field === 'tags' && Array.isArray(initialPayload[field])) {
                    promptData[field] = [...initialPayload[field]]; 
                 } else if (field === 'sections' && Array.isArray(initialPayload[field])) {
                     promptData[field] = JSON.parse(JSON.stringify(initialPayload[field])); 
                 } else if (field === 'audio_base64') {
                     promptData[field] = `<omitted length=${initialPayload[field].length}>`;
                 } else {
                    promptData[field] = initialPayload[field];
                 }
            }
        });
         if (!promptData.tags) promptData.tags = DEFAULT_TAGS;
         if (!promptData.lyrics) promptData.lyrics = null;
         if (!promptData.prompt) promptData.prompt = null;
    }

    taskData[taskId] = {
        type,
        status_history: [],
        prompt_data: promptData, 
        latest_api_response: null, 
        // Other fields like pollAttempts, intervalId are managed in activePolls
    };

    storeStatusUpdate(taskId, { status: 'SUBMITTED', timestamp: new Date().toISOString() });

    const taskIds = Object.keys(taskData);
    if (taskIds.length > MAX_TASK_STORAGE) {
        let oldestTaskId = taskIds[0];
        let oldestTimestamp = Infinity;

        taskIds.forEach(id => {
            const firstStatus = taskData[id]?.status_history?.[0];
            if (firstStatus?.timestamp) {
                const timestamp = new Date(firstStatus.timestamp).getTime();
                if (timestamp < oldestTimestamp) {
                    oldestTimestamp = timestamp;
                    oldestTaskId = id;
                }
            }
        });

        if (taskData[oldestTaskId]) {
             stopStatusPolling(oldestTaskId); 
             delete taskData[oldestTaskId];
             console.log(`Removed oldest task data (${oldestTaskId}) to limit memory usage.`);
        }
    }
}

function storeStatusUpdate(taskId, apiResponseData) {
    if (!taskData[taskId] && apiResponseData.status !== 'SUBMITTED') { 
         console.warn(`Task data for ${taskId} not found. Cannot store status update:`, apiResponseData.status);
         return;
    }

    taskData[taskId].latest_api_response = apiResponseData;

    if (!STORE_STATUS_HISTORY || !taskData[taskId]) return; 

    const history = taskData[taskId].status_history;

    const timestamp = apiResponseData.created_at || apiResponseData.timestamp || new Date().toISOString();

    const statusEntry = {
        status: apiResponseData.status || 'UNKNOWN',
        timestamp: timestamp,
        error_message: apiResponseData.error_message || null
    };

    const lastStatus = history.length > 0 ? history[history.length - 1] : null;

    const keyStatuses = ['GENERATING', 'SUCCESS', 'FAILURE', 'TIMEOUT', 'SUBMITTED'];
    if (lastStatus && lastStatus.status === statusEntry.status && !keyStatuses.includes(statusEntry.status)) {
         return; 
    } else {
        history.push(statusEntry);
        if (history.length > MAX_STATUS_HISTORY) {
            history.shift(); 
        }
    }

     if (statusEntry.status === 'SUCCESS' && taskData[taskId].latest_api_response) {
        const finalData = taskData[taskId].latest_api_response;
        taskData[taskId].created_at = finalData.created_at; 
        taskData[taskId].song_paths = finalData.song_paths;
        const promptData = taskData[taskId].prompt_data || {};
         if (finalData.lyrics) promptData.lyrics = finalData.lyrics; 
         if (finalData.tags) promptData.tags = finalData.tags; 
         if (finalData.prompt) promptData.prompt = finalData.prompt; 
         if (finalData.seed) promptData.seed = finalData.seed;
         if (finalData.extend_params) promptData.extend_params = finalData.extend_params;
         if (finalData.inpaint_params) promptData.inpaint_params = finalData.inpaint_params;
         taskData[taskId].prompt_data = promptData; 
    } else if (statusEntry.status === 'FAILURE') {
         taskData[taskId].error_message = statusEntry.error_message; 
    } else if (statusEntry.status === 'TIMEOUT') {
        taskData[taskId].error_message = statusEntry.error_message; 
     }
}

// --- Add Song to Gallery ---
function addSongToGallery(finalApiResponseData, taskId) {
    const task = taskData[taskId]; 
    if (!task || !finalApiResponseData || finalApiResponseData.status !== 'SUCCESS' || !finalApiResponseData.song_paths || finalApiResponseData.song_paths.length === 0) {
        console.warn(`Cannot add song to gallery for task ${taskId}. Missing data or task did not succeed.`);
        return;
    }

    if (generatedSongs.some(song => song.task_id === taskId)) {
         console.log(`Song for task ${taskId} already in gallery.`);
         renderGallery(); 
         return;
    }

    const song = {
        id: finalApiResponseData.id || taskId, 
        task_id: taskId,
        audio_url: finalApiResponseData.song_paths[0], 
        tags: finalApiResponseData.tags || task.prompt_data?.tags || [],
        lyrics: finalApiResponseData.lyrics || task.prompt_data?.lyrics || '',
        prompt: finalApiResponseData.prompt || task.prompt_data?.prompt || '',
        created_at: finalApiResponseData.created_at || new Date().toISOString(),
        status_history: [...task.status_history], 
        prompt_data: { ...(task.prompt_data || {}) } 
    };

    generatedSongs.unshift(song);

    if (generatedSongs.length > GALLERY_MAX_DISPLAY) {
         generatedSongs.pop(); 
     }

    console.log("Added song to gallery:", song.id);
    renderGallery(); 
}

// --- Event Listeners ---

// Tab Switching
tabButtons.forEach(button => {
    button.addEventListener('click', () => {
        const targetId = button.dataset.target;
        tabButtons.forEach(btn => btn.classList.remove('active'));
        tabContents.forEach(content => content.classList.remove('active'));
        button.classList.add('active');
        const targetContent = document.getElementById(targetId);
        if (targetContent) targetContent.classList.add('active');
    });
});

// Enable/Disable Bit Rate Select based on Format
function handleOutputFormatChange(formatSelectId, bitRateSelectId) {
    const formatSelect = document.getElementById(formatSelectId);
    const bitRateSelect = document.getElementById(bitRateSelectId);
    if (!formatSelect || !bitRateSelect) return;

    const updateBitrateState = () => {
        const selectedFormat = formatSelect.value;
        bitRateSelect.disabled = !['mp3', 'm4a'].includes(selectedFormat);
        if (bitRateSelect.disabled) {
             bitRateSelect.value = ''; 
        }
    };
    formatSelect.addEventListener('change', updateBitrateState);
    updateBitrateState(); 
}
handleOutputFormatChange('generate-output-format', 'generate-output-bit-rate');
handleOutputFormatChange('extend-output-format', 'extend-output-bit-rate');
handleOutputFormatChange('inpaint-output-format', 'inpaint-output-bit-rate');

// Handle Audio Source Selection (URL vs Upload)
function handleAudioSourceChange(sourceSelectId, urlGroupId, uploadGroupId, urlInputId, fileInputId) {
    const sourceSelect = document.getElementById(sourceSelectId);
    const urlGroup = document.getElementById(urlGroupId);
    const uploadGroup = document.getElementById(uploadGroupId);
    const urlInput = document.getElementById(urlInputId);
    const fileInput = document.getElementById(fileInputId);

    if (!sourceSelect || !urlGroup || !uploadGroup || !urlInput || !fileInput) return;

    const updateSourceDisplay = () => {
        const isUrl = sourceSelect.value === 'url';
        urlGroup.style.display = isUrl ? 'block' : 'none';
        uploadGroup.style.display = isUrl ? 'none' : 'block';
        urlInput.required = isUrl;
        fileInput.required = !isUrl;
        if (isUrl) fileInput.value = '';
        else urlInput.value = '';
    };
    sourceSelect.addEventListener('change', updateSourceDisplay);
    updateSourceDisplay(); 
}
handleAudioSourceChange('extend-audio-source', 'extend-audio-url-group', 'extend-audio-upload-group', 'extend-audio-url', 'extend-audio-file');
handleAudioSourceChange('inpaint-audio-source', 'inpaint-audio-url-group', 'inpaint-audio-upload-group', 'inpaint-audio-url', 'inpaint-audio-file');

// --- Payload Construction Helper ---
function buildPayload(formId, type) {
    const form = document.getElementById(formId);
    if (!form) return null;

    const payload = {};

    payload.instrumental = form.querySelector(`#${type}-instrumental`)?.checked || false;
    payload.prompt_strength = parseFloat(form.querySelector(`#${type}-prompt-strength`)?.value) || DEFAULT_PROMPT_STRENGTH;
    payload.seed = parseInt(form.querySelector(`#${type}-seed`)?.value) || null;
    payload.webhook_url = form.querySelector(`#${type}-webhook-url`)?.value || null;
    payload.num_songs = parseInt(form.querySelector(`#${type}-num-songs`)?.value) || DEFAULT_NUM_SONGS;
    payload.output_format = form.querySelector(`#${type}-output-format`)?.value || DEFAULT_OUTPUT_FORMAT;
    const bitRateVal = form.querySelector(`#${type}-output-bit-rate`)?.value;
    payload.output_bit_rate = bitRateVal ? parseInt(bitRateVal) : null;

    const tags = parseTags(form.querySelector(`#${type}-tags`)?.value || '');
    const lyrics = form.querySelector(`#${type}-lyrics`)?.value || null;
    const prompt = form.querySelector(`#${type}-prompt`)?.value || null;

    const contentParams = {};
    if (tags.length > 0) contentParams.tags = tags;
    if (lyrics) contentParams.lyrics = lyrics;
    if (prompt) contentParams.prompt = prompt;

    if (payload.instrumental) {
        delete contentParams.lyrics;
        if (contentParams.tags && contentParams.prompt) {
            delete contentParams.tags;
        }
    } else {
        if (type === 'inpaint') {
            if (!contentParams.lyrics) {
                throw new Error("Lyrics are required for inpainting.");
            }
             if (contentParams.tags && contentParams.prompt) {
                 delete contentParams.tags;
             }
        } else { 
            const providedContentKeys = Object.keys(contentParams);
            if (providedContentKeys.length === 0) {
                throw new Error("Please provide at least one of: Tags, Lyrics, or Prompt.");
            }
            if (providedContentKeys.length > MAX_CONTENT_PARAMS) {
                 const paramsToSend = {};
                 let count = 0;
                 for (const key of GENERATION_PARAM_PRIORITY) {
                     if (contentParams[key]) {
                         paramsToSend[key] = contentParams[key];
                         count++;
                         if (count >= MAX_CONTENT_PARAMS) break;
                     }
                 }
                 Object.assign(payload, paramsToSend); 
            } else {
                 Object.assign(payload, contentParams); 
            }
        }
    }

    if (type === 'extend') {
        payload.side = form.querySelector('#extend-side')?.value;
        const extendDuration = parseFloat(form.querySelector('#extend-duration')?.value);
         if (isNaN(extendDuration) || extendDuration <= 0 || extendDuration > 85.0) {
            throw new Error("Extend Duration must be a number between 0 (exclusive) and 85.0 seconds.");
         }
         payload.extend_duration = extendDuration;
        payload.crop_duration = parseFloat(form.querySelector('#extend-crop-duration')?.value) || 0.0;
    } else if (type === 'inpaint') {
        const start = parseFloat(form.querySelector('#inpaint-sections-start')?.value);
        const end = parseFloat(form.querySelector('#inpaint-sections-end')?.value);
        if (isNaN(start) || isNaN(end) || start < 0 || end <= start) {
            throw new Error("Please enter valid start and end times (seconds, end > start).");
        }
        payload.sections = [[start, end]]; 
        payload.selection_crop = form.querySelector('#inpaint-selection-crop')?.checked || false;
    }

    if (type === 'extend' || type === 'inpaint') {
         const audioSource = form.querySelector(`#${type}-audio-source`)?.value;
         const audioUrlInput = form.querySelector(`#${type}-audio-url`);
         const audioFileInput = form.querySelector(`#${type}-audio-file`);

         if (audioSource === 'url') {
             if (!audioUrlInput?.value) throw new Error("Audio URL is required.");
             payload.audio_url = audioUrlInput.value;
         } else if (audioSource === 'upload') {
             if (!audioFileInput?.files?.length) throw new Error("Audio File is required.");
             payload.audio_base64_placeholder = audioFileInput.files[0]; 
         } else {
            throw new Error("Invalid audio source selected.");
         }
     }

    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
             const keepFalsey = ['crop_duration', 'selection_crop', 'instrumental'];
             if (!keepFalsey.includes(key)) {
                 delete payload[key];
             }
        }
    });

    return payload;
}

// Generate Form Submission
generateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = generateResponseOutput;
    setFormEnabled(generateForm, false); 

    try {
        const payload = buildPayload('generate-form', 'generate');
        await submitTask('generate', payload, outputElement, generateForm);
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(generateForm, true); 
    }
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = extendResponseOutput;
    setFormEnabled(extendForm, false);

    try {
        const payload = buildPayload('extend-form', 'extend');

        if (payload.audio_base64_placeholder) {
             outputElement.textContent = 'Reading audio file...';
             const fileToRead = payload.audio_base64_placeholder;
             delete payload.audio_base64_placeholder; 
             try {
                 payload.audio_base64 = await readFileAsBase64(fileToRead);
             } catch (readError) {
                 throw readError; 
             }
        }

        await submitTask('extend', payload, outputElement, extendForm);
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(extendForm, true); 
    }
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = inpaintResponseOutput;
    setFormEnabled(inpaintForm, false);

    try {
        const payload = buildPayload('inpaint-form', 'inpaint');

        if (payload.audio_base64_placeholder) {
             outputElement.textContent = 'Reading audio file...';
             const fileToRead = payload.audio_base64_placeholder;
             delete payload.audio_base64_placeholder; 
              try {
                 payload.audio_base64 = await readFileAsBase64(fileToRead);
             } catch (readError) {
                 throw readError; 
             }
        }

        await submitTask('inpaint', payload, outputElement, inpaintForm);
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(inpaintForm, true); 
    }
});

// Status Checking Form
statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value.trim();
    if (!taskId) {
        alert("Please enter a Task ID.");
        return;
    }

    statusResponseOutput.textContent = 'Requesting status...';
    statusUpdatesDiv.innerHTML = '';
    songLinksDiv.innerHTML = '';

    startStatusPolling(taskId); 
});

// Gallery Refresh and Sort
galleryRefreshButton.addEventListener('click', renderGallery);
gallerySortSelect.addEventListener('change', renderGallery);

// --- Initial Setup ---
function initializeApp() {
    if (tabButtons.length > 0) tabButtons[0].click(); 

    configureAttributionLink();

    galleryContainer.innerHTML = `<div class="gallery-loading">${GALLERY_LOADING_TEXT}</div>`;
    renderGallery(); 

    if (GALLERY_ENABLE_DETAILED_VIEW) {
        initDetailedView();
    }

    console.log("Sonauto Frontend Initialized (Direct API Mode)");
}

function configureAttributionLink() {
    const link = document.getElementById('attribution-link');
    if (!link) return;

    link.innerHTML = ''; 

    const logo = document.createElement('img');
    logo.src = '/sonauto.png'; 
    logo.alt = 'Sonauto Logo';
    logo.style.width = `${ATTRIBUTION_LOGO_WIDTH}px`;
    logo.style.height = 'auto';
    logo.style.marginRight = `${ATTRIBUTION_LOGO_MARGIN}px`;
    logo.style.verticalAlign = 'middle'; 

    const text = document.createElement('span');
    text.textContent = ATTRIBUTION_TEXT;
    text.style.verticalAlign = 'middle';

    link.appendChild(logo);
    link.appendChild(text);

    Object.assign(link.style, {
        backgroundColor: ATTRIBUTION_BACKGROUND_COLOR,
        color: ATTRIBUTION_TEXT_COLOR,
        fontSize: `${ATTRIBUTION_FONT_SIZE}px`,
        padding: ATTRIBUTION_PADDING,
        borderRadius: `${ATTRIBUTION_BORDER_RADIUS}px`,
        border: `${ATTRIBUTION_BORDER_WIDTH}px solid ${ATTRIBUTION_BORDER_COLOR}`,
        position: 'fixed',
        top: `${ATTRIBUTION_TOP_POSITION}px`,
        right: `${ATTRIBUTION_RIGHT_POSITION}px`,
        zIndex: '1000',
        display: 'inline-flex', 
        alignItems: 'center',    
        textDecoration: 'none',
        boxShadow: '0 2px 5px rgba(0, 0, 0, 0.2)',
        transition: 'all 0.3s ease'
    });

     link.onmouseover = () => {
        link.style.backgroundColor = '#333'; 
        link.style.transform = 'translateY(-2px)';
        link.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.3)';
     };
     link.onmouseout = () => {
        link.style.backgroundColor = ATTRIBUTION_BACKGROUND_COLOR; 
        link.style.transform = 'translateY(0px)';
        link.style.boxShadow = '0 2px 5px rgba(0, 0, 0, 0.2)';
     };
}

document.addEventListener('DOMContentLoaded', initializeApp);