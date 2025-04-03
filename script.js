// Import config values - Adjusted for direct API usage
import {
    SONAUTO_API_BASE_URL, PROXY_URL, // Added PROXY_URL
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

// --- Helper Functions ---
function getApiKey() {
    const key = apiKeyInput.value.trim();
    if (!key) {
        // Display error prominently if key is missing during an API call attempt
        // We'll check this within callSonautoApi
        return null;
    }
    // Ensure Bearer prefix
    return key.startsWith('Bearer ') ? key : `Bearer ${key}`;
}

function displayResponse(outputElement, data) {
    outputElement.textContent = JSON.stringify(data, null, 2);
}

function displayError(outputElement, errorData, isApiError = false) {
    console.error("Error:", errorData);
    let message = 'An unknown error occurred.';
    let detail = '';

    if (errorData instanceof Error) { // Network error or JS error
        message = errorData.message;
    } else if (typeof errorData === 'object' && errorData !== null) { // Likely API error object
        message = errorData.message || errorData.error || 'API Error';
        if (errorData.detail) {
            // Attempt to format FastAPI validation errors nicely
            if (Array.isArray(errorData.detail) && errorData.detail.length > 0 && errorData.detail[0]?.loc) {
                 try {
                     detail = errorData.detail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
                 } catch (e) { detail = JSON.stringify(errorData.detail); }
            } else if (typeof errorData.detail === 'string') {
                 // Check if the detail string itself is JSON
                 try {
                     const nestedDetail = JSON.parse(errorData.detail);
                     if (Array.isArray(nestedDetail) && nestedDetail[0]?.loc) {
                         detail = nestedDetail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
                     } else {
                        detail = JSON.stringify(nestedDetail, null, 2); // Pretty print if it's other JSON
                     }
                 } catch (e) {
                     detail = errorData.detail; // Keep as string if not JSON
                 }
            } else {
                 detail = JSON.stringify(errorData.detail);
            }
        } else if (errorData.statusCode) {
            detail = `Status Code: ${errorData.statusCode}`;
        }
    } else if (typeof errorData === 'string') { // Simple string error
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

        // Check file size before reading
        const fileSizeMB = file.size / (1024 * 1024);
        if (fileSizeMB > MAX_UPLOAD_SIZE_MB) {
            return reject(new Error(`File size (${fileSizeMB.toFixed(1)}MB) exceeds the ${MAX_UPLOAD_SIZE_MB}MB limit.`));
        }

        const reader = new FileReader();
        reader.onload = () => {
            // result includes "data:audio/ogg;base64,<actual_base64_string>"
            // We only need the part after the comma
            const base64String = reader.result?.split(',')[1];
            if (!base64String) {
                 reject(new Error("Could not read file content as Base64."));
                 return;
            }
            // Approximate check for Base64 string size (slightly larger than original)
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

// Disable/Enable form submit buttons
function setFormEnabled(formElement, isEnabled) {
    const button = formElement.querySelector('button[type="submit"]');
    if (button) {
        button.disabled = !isEnabled;
        button.textContent = isEnabled ? button.dataset.originalText || 'Submit' : 'Processing...';
         // Store original text if not already stored
         if (isEnabled && !button.dataset.originalText) {
            // Get text content excluding potential spinner icon if added later
             button.dataset.originalText = button.textContent;
         }
    }
}

// --- Gallery Functions (In-Memory) ---

function renderGallery() {
    galleryTitle.textContent = GALLERY_TITLE; // Set title from config

    if (generatedSongs.length === 0) {
        galleryContainer.innerHTML = `<div class="gallery-loading">${GALLERY_EMPTY_TEXT}</div>`;
        return;
    }

    // Sort songs
    const sortOption = gallerySortSelect.value;
    let sortedSongs = [...generatedSongs];

    if (sortOption === 'newest') {
        sortedSongs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else if (sortOption === 'oldest') {
        sortedSongs.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    }

    // Limit display (only applied after sorting)
    sortedSongs = sortedSongs.slice(0, GALLERY_MAX_DISPLAY);

    // Clear container
    galleryContainer.innerHTML = '';

    // Render each song card
    sortedSongs.forEach(song => {
        const songCard = document.createElement('div');
        songCard.className = 'song-card';
        songCard.dataset.taskId = song.task_id; // Store task_id for potential actions

        const title = document.createElement('div');
        title.className = 'song-card-title';
        // Try to find a meaningful title from prompt, lyrics start, or tags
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
        title.title = song.prompt_data?.prompt || song.prompt_data?.lyrics || displayTitle; // Tooltip for longer titles

        const info = document.createElement('div');
        info.className = 'song-card-info';
        const creationDate = song.created_at ? new Date(song.created_at).toLocaleDateString() : 'Unknown date';
        info.textContent = `Generated on ${creationDate}`;

        const tagsContainer = document.createElement('div');
        tagsContainer.className = 'song-card-tags';
        if (song.tags && song.tags.length > 0) {
            song.tags.slice(0, 5).forEach(tag => { // Limit visible tags initially
                const tagSpan = document.createElement('span');
                tagSpan.className = 'song-card-tag';
                tagSpan.textContent = tag;
                tagsContainer.appendChild(tagSpan);
            });
        }

        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = song.audio_url;
        audio.preload = 'metadata'; // Don't load full audio until played

        const controls = document.createElement('div');
        controls.className = 'song-card-controls';
        // Future controls could go here

        songCard.appendChild(title);
        songCard.appendChild(info);
        songCard.appendChild(tagsContainer);
        songCard.appendChild(audio);
        songCard.appendChild(controls);

        // Add click handler for detailed view if enabled
        if (GALLERY_ENABLE_DETAILED_VIEW) {
            songCard.addEventListener('click', (e) => {
                // Prevent opening modal if click was on the audio player controls
                if (e.target.closest('audio')) {
                    return;
                }
                // Find the full song details from generatedSongs array
                const fullSongData = generatedSongs.find(s => s.task_id === song.task_id);
                if (fullSongData) {
                    showSongDetails(fullSongData);
                } else {
                    console.warn("Could not find full song data for task ID:", song.task_id);
                    // Show basic details from the card's song object as fallback
                    showSongDetails(song);
                }
            });
             songCard.style.cursor = 'pointer'; // Indicate clickable
        }


        galleryContainer.appendChild(songCard);
    });
}

// --- Detailed View Modal ---

function initDetailedView() {
    if (!GALLERY_ENABLE_DETAILED_VIEW || document.getElementById('song-detail-modal')) {
        return; // Don't re-initialize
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
    // Transition for content can be added if needed, e.g., transform


    const closeButton = document.createElement('button');
    closeButton.className = 'modal-close';
    closeButton.innerHTML = '&times;'; // HTML entity for 'x'
    closeButton.style.fontSize = `${MODAL_CLOSE_BUTTON_SIZE}px`;
    closeButton.setAttribute('aria-label', 'Close song details');
    closeButton.addEventListener('click', () => modalOverlay.classList.remove('active'));

    const songDetailsContainer = document.createElement('div');
    songDetailsContainer.id = 'song-details-container';

    modalContent.appendChild(closeButton);
    modalContent.appendChild(songDetailsContainer);
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);

    // Close modal on overlay click
    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) {
            modalOverlay.classList.remove('active');
        }
    });

    // Close modal on Escape key press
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
        initDetailedView(); // Try to initialize if missing
        modal = document.getElementById('song-detail-modal');
        container = document.getElementById('song-details-container');
        if (!modal || !container) return; // Still failed
    }

    // Use data from the provided song object (which should be from generatedSongs array)
    container.innerHTML = ''; // Clear previous

    const header = document.createElement('div');
    header.className = 'song-details-header';

    const title = document.createElement('h2');
    title.className = 'song-details-title';
    // Use the full prompt/lyrics/tags for the title in the modal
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
    // Use prompt data stored during task creation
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
        // Fallback to initial tags if final ones aren't in song object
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
    // Use lyrics data stored during task creation or from final API response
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
    // Get history from taskData using song.task_id as key
    const taskHistory = taskData[song.task_id]?.status_history || song.status_history || [];
    if (taskHistory.length > 0) {
        let statusHtml = '<div class="song-details-status-history">';
        // Show latest first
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
    // Get full prompt data from taskData
    const promptData = taskData[song.task_id]?.prompt_data || song.prompt_data;
    if (promptData && Object.keys(promptData).length > 0) {
        // Create a copy and remove base64 if present before stringifying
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
    // Show final parameters from the last API response if available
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
             output_format: finalApiResponse.output_format, // Assuming API returns this
             output_bit_rate: finalApiResponse.output_bit_rate // Assuming API returns this
         };
         // Clean up null/undefined values for display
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
        // Alerting here provides immediate feedback if the key is missing
        alert("API Key is missing. Please enter it in the Authentication section.");
        throw new Error("API Key is missing.");
    }

    // *** CORS Explanation ***
    // Direct calls from a browser ('https://<your-origin>') to a different domain ('https://api.sonauto.ai')
    // require the *target server* (api.sonauto.ai) to send specific CORS headers
    // (like `Access-Control-Allow-Origin: *` or `Access-Control-Allow-Origin: https://<your-origin>`).
    // If these headers are missing, the browser will block the request for security reasons.
    // This is a server-side configuration issue on the Sonauto API end.
    // A common workaround is to use a proxy server:
    // Browser -> Your Proxy Server (same origin or CORS-enabled) -> Sonauto API
    // The PROXY_URL config option allows specifying such a proxy.

    const targetUrl = PROXY_URL
        ? `${PROXY_URL}${endpoint}` // Route through proxy if configured
        : `${SONAUTO_API_BASE_URL}${endpoint}`; // Call Sonauto directly otherwise

    console.log(`Calling API: ${method} ${targetUrl}`);
    console.log(PROXY_URL ? "(via Proxy)" : "(Direct Call - CORS may block)");


    const options = {
        method: method,
        headers: {
            'Authorization': apiKey,
            // Content-Type is set below only if there's a payload
            // If using a proxy, you might need additional headers depending on its implementation
        },
        // 'mode': 'cors' is the default. 'no-cors' prevents reading the response, making it unsuitable here.
    };

    if (payload && (method === 'POST' || method === 'PUT')) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(payload);
    }

    console.log(`Calling Sonauto API: ${method} ${targetUrl}`); // Updated log to show targetUrl
    if (payload) {
        // Avoid logging full base64
        const logPayload = { ...payload };
        if (logPayload.audio_base64) logPayload.audio_base64 = `<base64_omitted length=${logPayload.audio_base64.length}>`;
        console.log("Payload:", JSON.stringify(logPayload, null, 2));
    }

    const response = await fetch(targetUrl, options); // Use targetUrl

    if (!response.ok) {
        let errorBody = await response.text(); // Read error body as text first
        let errorData = {
            message: `API request failed with status ${response.status}`,
            statusCode: response.status,
            detail: errorBody // Store raw text detail initially
        };
        try {
            // Try parsing the raw text body as JSON
            const parsedJson = JSON.parse(errorBody);
            // If parsing succeeds, store the parsed JSON object as detail
            errorData.detail = parsedJson;
            // Optionally extract a message from the parsed JSON if available
             if (parsedJson.message) errorData.message = parsedJson.message;
             if (parsedJson.error) errorData.message = parsedJson.error; // Use 'error' field if present

        } catch (e) {
            // If parsing fails, keep the raw text as detail
            console.warn("API error response body was not valid JSON:", errorBody);
        }

        console.error("API Error Response:", errorData);
        throw errorData; // Throw an object including status code and parsed/raw detail
    }

    // Handle successful response
    // Check Content-Type because status endpoint (if used) might return plain text
    // However, we are now using GET /generations/{task_id} which should always return JSON
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
        return await response.json();
    } else {
        // Should not happen with GET /generations/{task_id}, but handle defensively
        console.warn("API response was successful but not JSON. Content-Type:", contentType);
        return await response.text();
    }
}

// --- Task Submission ---
async function submitTask(type, payload, outputElement, formElement) {
    setFormEnabled(formElement, false); // Disable submit button
    outputElement.textContent = 'Sending request to Sonauto API...';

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
            statusTaskIdInput.value = taskId; // Update status form input

            // Store initial task data (including the payload used)
            storeTaskData(taskId, type, payload);

            outputElement.textContent += `\n\nTask submitted successfully. Task ID: ${taskId}.\nPolling status...`;
            startStatusPolling(taskId); // Start polling for status
        } else {
             // Handle cases where API responds 2xx but without a task_id (unlikely)
             displayError(outputElement, { message: "API response did not include a task_id.", detail: responseData });
        }

    } catch (error) {
        // Error object thrown by callSonautoApi (includes status code and parsed detail) or fetch itself
        displayError(outputElement, error, true); // Pass the error object directly
    } finally {
        setFormEnabled(formElement, true); // Re-enable submit button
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
        checkStatus(taskId, true); // Force immediate check and display update
        return;
    }

    console.log(`Starting status polling for task: ${taskId}`);

    // Clear previous status display only if this task ID matches the one in the input field
    if (statusTaskIdInput.value === taskId) {
         statusResponseOutput.textContent = 'Polling status...';
         statusUpdatesDiv.innerHTML = ''; // Clear history display
         songLinksDiv.innerHTML = ''; // Clear song links
    }

    activePolls[taskId] = {
        intervalId: null,
        attempts: 0
    };

    // Perform initial check immediately
    checkStatus(taskId);

    // Then set interval for subsequent checks
    activePolls[taskId].intervalId = setInterval(() => {
        checkStatus(taskId);
    }, POLLING_INTERVAL_MS);
}

async function checkStatus(taskId, forceUpdateDisplay = false) {
    if (!activePolls[taskId] && !forceUpdateDisplay) { // Allow forced check even if polling stopped/not active
        console.warn(`checkStatus called for task ${taskId}, but polling is not active.`);
        return;
    }

    // Increment attempts only if polling is active
    if (activePolls[taskId]) {
        activePolls[taskId].attempts++;
        console.log(`Checking status for task ${taskId} (Attempt ${activePolls[taskId].attempts})`);
    } else {
         console.log(`Checking status for task ${taskId} (Manual check)`);
    }

    try {
        // Use the GET /generations/{task_id} endpoint which gives full details
        const statusData = await callSonautoApi(`/generations/${taskId}`, 'GET');

        // Store the status update locally (handles history storage)
        storeStatusUpdate(taskId, statusData);

        // Update UI only if this task is the one currently displayed in the status section OR forced
        if (statusTaskIdInput.value === taskId || forceUpdateDisplay) {
            displayResponse(statusResponseOutput, statusData); // Show raw API response
            updateStatusDisplay(taskId); // Update history/links based on stored data for this task
        }

        // Check for terminal state using the retrieved status data
        if (typeof statusData === 'object' && statusData !== null && (statusData.status === 'SUCCESS' || statusData.status === 'FAILURE')) {
            console.log(`Task ${taskId} reached final state: ${statusData.status}. Stopping polling.`);
            stopStatusPolling(taskId); // Stop interval if active

            if (statusData.status === 'SUCCESS') {
                // Add to gallery using the full data retrieved
                addSongToGallery(statusData, taskId);
            }
            return; // Stop further execution in this check
        }

        // Check max attempts only if polling is active
        if (activePolls[taskId] && activePolls[taskId].attempts >= MAX_POLLING_ATTEMPTS) {
             console.warn(`Task ${taskId} reached max polling attempts (${MAX_POLLING_ATTEMPTS}). Stopping polling.`);
             stopStatusPolling(taskId);
             // Store a final "TIMEOUT" status
             storeStatusUpdate(taskId, { status: "TIMEOUT", timestamp: new Date().toISOString(), error_message: `Polling timed out after ${MAX_POLLING_ATTEMPTS} attempts.` });

             // Update UI to show timeout only if this task is currently displayed
             if (statusTaskIdInput.value === taskId) {
                 updateStatusDisplay(taskId); // Refresh display to show TIMEOUT status
             }
        }

    } catch (error) {
        console.error(`Error checking status for task ${taskId}:`, error);
        // Update UI only if this task is currently displayed
        if (statusTaskIdInput.value === taskId || forceUpdateDisplay) {
             displayError(statusResponseOutput, error, true); // Show error in response box
             // Add error message to history display
             statusUpdatesDiv.innerHTML = `<p class="status-FAILURE">Error fetching status updates: ${error.message || 'Unknown error'}. Check console for details.</p>`;
        }
        // Stop polling on error to prevent repeated failures (e.g., invalid task ID, auth error)
        stopStatusPolling(taskId);
         // Store a specific "FETCH_ERROR" status? Or rely on the console/response box error display?
         // Let's just display the error for now.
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
    // Get the latest data stored for this task
    const localTask = taskData[taskId];
    if (!localTask) {
        // If no local data, maybe it's an old task ID entered manually
        // We already displayed the raw response, maybe show a message?
         if (statusTaskIdInput.value === taskId) {
            statusUpdatesDiv.innerHTML = `<p>Status history not available for this task in the current session.</p>`;
            songLinksDiv.innerHTML = '';
         }
        return;
    }

    const history = localTask.status_history || [];
    const latestApiResponse = localTask.latest_api_response || {}; // Use latest full API response if stored
    const currentStatus = latestApiResponse.status || (history.length > 0 ? history[history.length - 1].status : 'UNKNOWN');

    // Update status history display
     statusUpdatesDiv.innerHTML = ''; // Clear previous history display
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

    // Display song links if successful
    songLinksDiv.innerHTML = ''; // Clear previous links
    if (currentStatus === 'SUCCESS' && latestApiResponse.song_paths && latestApiResponse.song_paths.length > 0) {
         latestApiResponse.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download/Play Song ${index + 1}`;
            a.target = '_blank'; // Open in new tab
            a.rel = 'noopener noreferrer';
            // Add download attribute? Maybe not, let user decide in new tab.
            // a.download = `sonauto_song_${taskId}_${index + 1}.${url.split('.').pop() || 'audio'}`;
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
                 // Handle specific structuring or copying if needed
                 if (field === 'tags' && Array.isArray(initialPayload[field])) {
                    promptData[field] = [...initialPayload[field]]; // Copy array
                 } else if (field === 'sections' && Array.isArray(initialPayload[field])) {
                     promptData[field] = JSON.parse(JSON.stringify(initialPayload[field])); // Deep copy array of arrays
                 } else if (field === 'audio_base64') {
                     // Avoid storing large base64 string, maybe store metadata?
                     promptData[field] = `<omitted length=${initialPayload[field].length}>`;
                 } else {
                    promptData[field] = initialPayload[field];
                 }
            }
        });
         // Ensure core fields are present even if null/empty in payload initially
         if (!promptData.tags) promptData.tags = DEFAULT_TAGS;
         if (!promptData.lyrics) promptData.lyrics = null;
         if (!promptData.prompt) promptData.prompt = null;
    }

    // Initialize task entry
    taskData[taskId] = {
        type,
        status_history: [],
        prompt_data: promptData, // Store the processed initial payload data
        latest_api_response: null, // Store the full last response from GET /generations/{task_id}
        // Other fields like pollAttempts, intervalId are managed in activePolls
    };

    // Add an initial 'SUBMITTED' status
    storeStatusUpdate(taskId, { status: 'SUBMITTED', timestamp: new Date().toISOString() });

    // Limit storage size
    const taskIds = Object.keys(taskData);
    if (taskIds.length > MAX_TASK_STORAGE) {
        // Find the oldest task based on the timestamp of its first status update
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
             stopStatusPolling(oldestTaskId); // Stop polling if removing active task data
             delete taskData[oldestTaskId];
             console.log(`Removed oldest task data (${oldestTaskId}) to limit memory usage.`);
        }
    }
}

function storeStatusUpdate(taskId, apiResponseData) {
    // If task doesn't exist (e.g., checking an old ID), don't store unless forced?
    // For now, assume taskData[taskId] might not exist if checking old task ID manually
    if (!taskData[taskId] && apiResponseData.status !== 'SUBMITTED') { // Allow storing initial 'SUBMITTED' even if taskData init races
         console.warn(`Task data for ${taskId} not found. Cannot store status update:`, apiResponseData.status);
         // If we want to store status for manually checked old tasks, we'd need to create an entry here.
         // Let's skip for now to keep storage focused on session tasks.
        return;
    }

    // Store the latest full API response for this task
     if (taskData[taskId]) {
        taskData[taskId].latest_api_response = apiResponseData;
     }

    if (!STORE_STATUS_HISTORY || !taskData[taskId]) return; // Ensure taskData exists before accessing history

    const history = taskData[taskId].status_history;

    // Use timestamp from API response ('created_at' for final states, maybe just 'timestamp' for intermediate?)
    // Let's standardize on a 'timestamp' property for history entries.
    const timestamp = apiResponseData.created_at || apiResponseData.timestamp || new Date().toISOString();

    const statusEntry = {
        status: apiResponseData.status || 'UNKNOWN',
        timestamp: timestamp,
        // Include error message if present in the API response
        error_message: apiResponseData.error_message || null
    };

    const lastStatus = history.length > 0 ? history[history.length - 1] : null;

    // Avoid flooding with identical statuses unless it's a key status like GENERATING or SUCCESS/FAILURE/TIMEOUT
     const keyStatuses = ['GENERATING', 'SUCCESS', 'FAILURE', 'TIMEOUT', 'SUBMITTED'];
    if (lastStatus && lastStatus.status === statusEntry.status && !keyStatuses.includes(statusEntry.status)) {
         // Optional: Update timestamp of last identical non-key status? Or just skip? Let's skip for cleaner history.
         // history[history.length - 1].timestamp = statusEntry.timestamp;
         return; // Don't add duplicate intermediate status
    } else {
        history.push(statusEntry);
        // Limit history size
        if (history.length > MAX_STATUS_HISTORY) {
            history.shift(); // Remove oldest
        }
    }

     // Update main task object with final details when SUCCESS is reached,
     // using the data from the latest_api_response stored above.
    if (statusEntry.status === 'SUCCESS' && taskData[taskId].latest_api_response) {
        const finalData = taskData[taskId].latest_api_response;
        taskData[taskId].created_at = finalData.created_at; // Final creation time
        taskData[taskId].song_paths = finalData.song_paths;
        // Update prompt_data with final values from API if they differ and exist
        const promptData = taskData[taskId].prompt_data || {};
         if (finalData.lyrics) promptData.lyrics = finalData.lyrics; // Overwrite initial lyrics with final ones
         if (finalData.tags) promptData.tags = finalData.tags; // Overwrite initial tags
         if (finalData.prompt) promptData.prompt = finalData.prompt; // Overwrite initial prompt
         if (finalData.seed) promptData.seed = finalData.seed;
         if (finalData.extend_params) promptData.extend_params = finalData.extend_params;
         if (finalData.inpaint_params) promptData.inpaint_params = finalData.inpaint_params;
         taskData[taskId].prompt_data = promptData; // Ensure updates are saved back

    } else if (statusEntry.status === 'FAILURE') {
         taskData[taskId].error_message = statusEntry.error_message; // Store final error message
    }
     else if (statusEntry.status === 'TIMEOUT') {
        taskData[taskId].error_message = statusEntry.error_message; // Store timeout message
     }
}

// --- Add Song to Gallery ---
function addSongToGallery(finalApiResponseData, taskId) {
    const task = taskData[taskId]; // Get our stored initial data + history
    if (!task || !finalApiResponseData || finalApiResponseData.status !== 'SUCCESS' || !finalApiResponseData.song_paths || finalApiResponseData.song_paths.length === 0) {
        console.warn(`Cannot add song to gallery for task ${taskId}. Missing data or task did not succeed.`);
        return;
    }

    // Check if already added
    if (generatedSongs.some(song => song.task_id === taskId)) {
         console.log(`Song for task ${taskId} already in gallery.`);
         renderGallery(); // Re-render in case data was updated (e.g., final tags/lyrics)
         return;
    }

    // Create a song object for the gallery using FINAL data from API where available,
    // falling back to initial prompt_data if needed.
    const song = {
        id: finalApiResponseData.id || taskId, // Use API generation ID
        task_id: taskId,
        // Title logic is handled in renderGallery based on available data
        audio_url: finalApiResponseData.song_paths[0], // Assuming first song if multiple generated
        // Use final API data preferentially
        tags: finalApiResponseData.tags || task.prompt_data?.tags || [],
        lyrics: finalApiResponseData.lyrics || task.prompt_data?.lyrics || '',
        prompt: finalApiResponseData.prompt || task.prompt_data?.prompt || '',
        created_at: finalApiResponseData.created_at || new Date().toISOString(),
        // Status history and prompt_data are primarily looked up via task_id in taskData
        // but we can attach a snapshot for robustness / if taskData gets pruned.
        status_history: [...task.status_history], // Copy history
        prompt_data: { ...(task.prompt_data || {}) } // Copy prompt data
    };

    // Add to the beginning of the array
    generatedSongs.unshift(song);

    // Limit gallery size in memory
     if (generatedSongs.length > GALLERY_MAX_DISPLAY) {
         generatedSongs.pop(); // Remove the oldest song from the end
     }

    console.log("Added song to gallery:", song.id);
    renderGallery(); // Re-render the gallery
}

// --- Event Listeners ---

// Tab Switching
tabButtons.forEach(button => {
    button.addEventListener('click', () => {
        const targetId = button.dataset.target;
        // Visually switch tabs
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
             bitRateSelect.value = ''; // Reset value if disabled
        }
    };
    formatSelect.addEventListener('change', updateBitrateState);
    updateBitrateState(); // Initial check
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
        // Clear the input that is not selected to avoid accidental submission
        if (isUrl) fileInput.value = '';
        else urlInput.value = '';
    };
    sourceSelect.addEventListener('change', updateSourceDisplay);
    updateSourceDisplay(); // Initial state
}
handleAudioSourceChange('extend-audio-source', 'extend-audio-url-group', 'extend-audio-upload-group', 'extend-audio-url', 'extend-audio-file');
handleAudioSourceChange('inpaint-audio-source', 'inpaint-audio-url-group', 'inpaint-audio-upload-group', 'inpaint-audio-url', 'inpaint-audio-file');

// --- Payload Construction Helper ---
function buildPayload(formId, type) {
    const form = document.getElementById(formId);
    if (!form) return null;

    const payload = {};

    // Common fields
    payload.instrumental = form.querySelector(`#${type}-instrumental`)?.checked || false;
    payload.prompt_strength = parseFloat(form.querySelector(`#${type}-prompt-strength`)?.value) || DEFAULT_PROMPT_STRENGTH;
    payload.seed = parseInt(form.querySelector(`#${type}-seed`)?.value) || null;
    payload.webhook_url = form.querySelector(`#${type}-webhook-url`)?.value || null;
    payload.num_songs = parseInt(form.querySelector(`#${type}-num-songs`)?.value) || DEFAULT_NUM_SONGS;
    payload.output_format = form.querySelector(`#${type}-output-format`)?.value || DEFAULT_OUTPUT_FORMAT;
    const bitRateVal = form.querySelector(`#${type}-output-bit-rate`)?.value;
    payload.output_bit_rate = bitRateVal ? parseInt(bitRateVal) : null;

    // Content fields (tags, lyrics, prompt)
    const tags = parseTags(form.querySelector(`#${type}-tags`)?.value || '');
    const lyrics = form.querySelector(`#${type}-lyrics`)?.value || null;
    const prompt = form.querySelector(`#${type}-prompt`)?.value || null;

    const contentParams = {};
    if (tags.length > 0) contentParams.tags = tags;
    if (lyrics) contentParams.lyrics = lyrics;
    if (prompt) contentParams.prompt = prompt;

    // Apply API rules for content params
    if (payload.instrumental) {
        // Instrumental: No lyrics. Only one of tags or prompt.
        delete contentParams.lyrics;
        if (contentParams.tags && contentParams.prompt) {
            // Prioritize prompt for instrumental if both provided
            console.warn("Instrumental generation: Both tags and prompt provided. Using prompt only.");
            delete contentParams.tags;
        }
        // If neither tags nor prompt provided for instrumental, that's okay.
    } else {
        // Not instrumental: Need at least one. Max two. Lyrics required for inpaint.
        if (type === 'inpaint') {
            if (!contentParams.lyrics) {
                throw new Error("Lyrics are required for inpainting.");
            }
             // For inpaint, API requires lyrics. Can also have tags OR prompt.
             if (contentParams.tags && contentParams.prompt) {
                 // Prioritize prompt if both provided alongside lyrics
                 console.warn("Inpainting: Both tags and prompt provided with lyrics. Using prompt and lyrics.");
                 delete contentParams.tags;
             }
             // If only lyrics provided, that's okay for inpaint.

        } else { // Generate or Extend (non-instrumental)
            const providedContentKeys = Object.keys(contentParams);
            if (providedContentKeys.length === 0) {
                throw new Error("Please provide at least one of: Tags, Lyrics, or Prompt.");
            }
            if (providedContentKeys.length > MAX_CONTENT_PARAMS) {
                 console.warn(`Cannot provide ${providedContentKeys.length} content params (limit ${MAX_CONTENT_PARAMS}). Prioritizing based on config.`);
                 const paramsToSend = {};
                 let count = 0;
                 for (const key of GENERATION_PARAM_PRIORITY) {
                     if (contentParams[key]) {
                         paramsToSend[key] = contentParams[key];
                         count++;
                         if (count >= MAX_CONTENT_PARAMS) break;
                     }
                 }
                 Object.assign(payload, paramsToSend); // Add prioritized params
            } else {
                 Object.assign(payload, contentParams); // Add all provided params (1 or 2)
            }
        }
    }
     // Add content params determined above (unless already added in the priority logic)
     if (!payload.tags && !payload.lyrics && !payload.prompt) {
        Object.assign(payload, contentParams);
     }

    // Type-specific fields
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
        payload.sections = [[start, end]]; // API expects array of [start, end] arrays
        payload.selection_crop = form.querySelector('#inpaint-selection-crop')?.checked || false;
         // Lyrics already handled in content param logic above for inpaint
    }

    // Audio source (Extend/Inpaint)
     if (type === 'extend' || type === 'inpaint') {
         const audioSource = form.querySelector(`#${type}-audio-source`)?.value;
         const audioUrlInput = form.querySelector(`#${type}-audio-url`);
         const audioFileInput = form.querySelector(`#${type}-audio-file`);

         if (audioSource === 'url') {
             if (!audioUrlInput?.value) throw new Error("Audio URL is required.");
             payload.audio_url = audioUrlInput.value;
         } else if (audioSource === 'upload') {
             if (!audioFileInput?.files?.length) throw new Error("Audio File is required.");
             // Base64 reading needs to happen asynchronously *before* this function returns
             // So, we return a placeholder/signal here, and handle async read in the event listener.
              payload.audio_base64_placeholder = audioFileInput.files[0]; // Store the File object
         } else {
            throw new Error("Invalid audio source selected.");
         }
     }

    // Remove null/empty optional values before sending
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
             // Keep crop_duration=0, selection_crop=false, instrumental=false if explicitly set/defaulted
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
    setFormEnabled(generateForm, false); // Disable button

    try {
        const payload = buildPayload('generate-form', 'generate');
        // No async audio handling needed for generate
        await submitTask('generate', payload, outputElement, generateForm);
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(generateForm, true); // Re-enable on build error
    }
     // submitTask handles re-enabling on API call completion/error
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = extendResponseOutput;
    setFormEnabled(extendForm, false);

    try {
        const payload = buildPayload('extend-form', 'extend');

        // Handle async Base64 read if file upload was selected
        if (payload.audio_base64_placeholder) {
             outputElement.textContent = 'Reading audio file...';
             const fileToRead = payload.audio_base64_placeholder;
             delete payload.audio_base64_placeholder; // Remove placeholder
             try {
                 payload.audio_base64 = await readFileAsBase64(fileToRead);
             } catch (readError) {
                 throw readError; // Propagate file read/size error
             }
        }

        await submitTask('extend', payload, outputElement, extendForm);
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(extendForm, true); // Re-enable on build/read error
    }
     // submitTask handles re-enabling on API call completion/error
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = inpaintResponseOutput;
    setFormEnabled(inpaintForm, false);

    try {
        const payload = buildPayload('inpaint-form', 'inpaint');

        // Handle async Base64 read if file upload was selected
        if (payload.audio_base64_placeholder) {
             outputElement.textContent = 'Reading audio file...';
             const fileToRead = payload.audio_base64_placeholder;
             delete payload.audio_base64_placeholder; // Remove placeholder
              try {
                 payload.audio_base64 = await readFileAsBase64(fileToRead);
             } catch (readError) {
                 throw readError; // Propagate file read/size error
             }
        }

        await submitTask('inpaint', payload, outputElement, inpaintForm);
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(inpaintForm, true); // Re-enable on build/read error
    }
    // submitTask handles re-enabling on API call completion/error
});

// Status Checking Form
statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value.trim();
    if (!taskId) {
        alert("Please enter a Task ID.");
        return;
    }
    // Stop any previous polling for *this specific task ID* if it exists
    // stopStatusPolling(taskId); // Let startStatusPolling handle overlaps correctly

    // Clear previous display *before* starting new poll/check
    statusResponseOutput.textContent = 'Requesting status...';
    statusUpdatesDiv.innerHTML = '';
    songLinksDiv.innerHTML = '';

    // Start polling or perform a single forced check
    startStatusPolling(taskId); // startStatusPolling will call checkStatus immediately
    // Alternatively, for a single check without polling:
    // checkStatus(taskId, true);
});

// Gallery Refresh and Sort
galleryRefreshButton.addEventListener('click', renderGallery);
gallerySortSelect.addEventListener('change', renderGallery);

// --- Initial Setup ---
function initializeApp() {
    // Activate the first tab
    if (tabButtons.length > 0) tabButtons[0].click(); // Simulate click to ensure handler runs

    // Configure attribution link
    configureAttributionLink();

    // Initial gallery render (will show empty message or loading)
    galleryContainer.innerHTML = `<div class="gallery-loading">${GALLERY_LOADING_TEXT}</div>`;
    renderGallery(); // Render immediately (might show empty)

    // Setup detailed view modal if enabled
    if (GALLERY_ENABLE_DETAILED_VIEW) {
        initDetailedView();
    }

    console.log("Sonauto Frontend Initialized (Direct API Mode)");
}

function configureAttributionLink() {
    const link = document.getElementById('attribution-link');
    if (!link) return;

    link.innerHTML = ''; // Clear existing content

    // Create logo image
    const logo = document.createElement('img');
    logo.src = '/sonauto.png'; // Path to the asset
    logo.alt = 'Sonauto Logo';
    logo.style.width = `${ATTRIBUTION_LOGO_WIDTH}px`;
    logo.style.height = 'auto';
    logo.style.marginRight = `${ATTRIBUTION_LOGO_MARGIN}px`;
    logo.style.verticalAlign = 'middle'; // Helps align with text

    // Create text span
    const text = document.createElement('span');
    text.textContent = ATTRIBUTION_TEXT;
    text.style.verticalAlign = 'middle';

    // Append logo and text
    link.appendChild(logo);
    link.appendChild(text);

    // Apply styles from config using CSS properties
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
        display: 'inline-flex', // Use flex for alignment
        alignItems: 'center',    // Center items vertically
        textDecoration: 'none',
        boxShadow: '0 2px 5px rgba(0, 0, 0, 0.2)',
        transition: 'all 0.3s ease'
    });

     // Add hover effect via JS (or preferably CSS if :hover is sufficient)
     link.onmouseover = () => {
        link.style.backgroundColor = '#333'; // Example hover color
        link.style.transform = 'translateY(-2px)';
        link.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.3)';
     };
     link.onmouseout = () => {
        link.style.backgroundColor = ATTRIBUTION_BACKGROUND_COLOR; // Revert to original
        link.style.transform = 'translateY(0px)';
        link.style.boxShadow = '0 2px 5px rgba(0, 0, 0, 0.2)';
     };
}

// --- Run Initialization ---
// Use DOMContentLoaded to ensure all elements are available
document.addEventListener('DOMContentLoaded', initializeApp);