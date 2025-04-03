// Import config values - Adjusted for direct API usage
import {
    SONAUTO_API_BASE_URL, DEFAULT_PROMPT_STRENGTH, POLLING_INTERVAL_MS, MAX_POLLING_ATTEMPTS,
    DEFAULT_NUM_SONGS, DEFAULT_OUTPUT_FORMAT, GALLERY_TITLE, GALLERY_MAX_DISPLAY,
    GALLERY_SORT_NEWEST_FIRST, GALLERY_ENABLE_DETAILED_VIEW, DETAILED_VIEW_HEIGHT,
    DETAILED_VIEW_WIDTH, MODAL_OVERLAY_BACKGROUND, MODAL_CONTENT_BORDER_RADIUS,
    MODAL_CLOSE_BUTTON_SIZE, MODAL_ANIMATION_DURATION, ATTRIBUTION_TEXT, ATTRIBUTION_BACKGROUND_COLOR,
    ATTRIBUTION_TEXT_COLOR, ATTRIBUTION_FONT_SIZE, ATTRIBUTION_PADDING, ATTRIBUTION_BORDER_RADIUS,
    ATTRIBUTION_LOGO_WIDTH, ATTRIBUTION_LOGO_MARGIN, ATTRIBUTION_BORDER_WIDTH, ATTRIBUTION_BORDER_COLOR,
    ATTRIBUTION_TOP_POSITION, ATTRIBUTION_RIGHT_POSITION, STORE_STATUS_HISTORY, MAX_STATUS_HISTORY,
    STORE_PROMPT_DATA, PROMPT_DATA_FIELDS, ENABLE_TASK_STORAGE, MAX_TASK_STORAGE,
    DEFAULT_TAGS, GENERATION_PARAM_PRIORITY, MAX_CONTENT_PARAMS, GALLERY_LOADING_TEXT, GALLERY_EMPTY_TEXT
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
// In-memory storage for task data and generated songs (replaces database)
const taskData = {}; // { taskId: { type, tags, prompt, lyrics, status_history, prompt_data, pollAttempts, intervalId } }
const generatedSongs = []; // Array of successful song objects { id, title, audio_url, tags, prompt, lyrics, created_at, task_id, status_history, prompt_data }
const activePolls = {}; // { taskId: { intervalId, attempts } }

// --- Helper Functions ---
function getApiKey() {
    const key = apiKeyInput.value.trim();
    if (!key) {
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
    } else if (typeof errorData === 'object' && errorData !== null) { // API error object
        message = errorData.message || errorData.error || 'API Error';
        if (errorData.detail) {
            // Attempt to format FastAPI validation errors nicely
            if (Array.isArray(errorData.detail) && errorData.detail.length > 0 && errorData.detail[0].loc) {
                 try {
                     detail = errorData.detail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
                 } catch (e) { detail = JSON.stringify(errorData.detail); }
            } else if (typeof errorData.detail === 'string') {
                 detail = errorData.detail;
            } else {
                 detail = JSON.stringify(errorData.detail);
            }
        } else if (errorData.statusCode) {
            detail = `Status Code: ${errorData.statusCode}`;
        }
    } else if (typeof errorData === 'string') { // Simple string error
        message = errorData;
    }

    outputElement.textContent = `Error: ${message}${detail ? `\nDetail: ${detail}` : ''}`;
}

function parseTags(tagsString) {
    return tagsString.split(',').map(tag => tag.trim()).filter(tag => tag);
}

async function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            // result includes "data:audio/ogg;base64,<actual_base64_string>"
            // We only need the part after the comma
            const base64String = reader.result.split(',')[1];
            if (!base64String) {
                 reject(new Error("Could not read file as Base64."));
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
    // Removed 'most-liked' sort

    // Limit display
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
        title.textContent = song.title || 'Untitled Song';

        const info = document.createElement('div');
        info.className = 'song-card-info';
        // Use creation date from the task data if available
        const creationDate = song.created_at ? new Date(song.created_at).toLocaleDateString() : 'Unknown date';
        info.textContent = `Generated on ${creationDate}`; // Removed 'Created by Anonymous'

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

        // Controls container (no longer needed for likes)
        const controls = document.createElement('div');
        controls.className = 'song-card-controls';
        // Add any future controls here (e.g., re-generate, view details)

        songCard.appendChild(title);
        songCard.appendChild(info);
        songCard.appendChild(tagsContainer);
        songCard.appendChild(audio);
        songCard.appendChild(controls);

        // Add click handler for detailed view if enabled
        if (GALLERY_ENABLE_DETAILED_VIEW) {
            songCard.addEventListener('click', () => {
                // Find the full song details (might be slightly different from gallery display version)
                const fullSongData = generatedSongs.find(s => s.task_id === song.task_id);
                if (fullSongData) {
                    showSongDetails(fullSongData);
                } else {
                    console.warn("Could not find full song data for task ID:", song.task_id);
                    // Optionally show basic details from the card's song object
                    showSongDetails(song);
                }
            });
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
    modalOverlay.style.transitionDuration = `${MODAL_ANIMATION_DURATION}ms`;


    const modalContent = document.createElement('div');
    modalContent.className = 'modal-content';
    modalContent.style.width = `${DETAILED_VIEW_WIDTH}px`;
    modalContent.style.maxHeight = `${DETAILED_VIEW_HEIGHT}px`;
    modalContent.style.borderRadius = `${MODAL_CONTENT_BORDER_RADIUS}px`;
    modalContent.style.transitionDuration = `${MODAL_ANIMATION_DURATION}ms`;


    const closeButton = document.createElement('button');
    closeButton.className = 'modal-close';
    closeButton.innerHTML = '&times;';
    closeButton.style.fontSize = `${MODAL_CLOSE_BUTTON_SIZE}px`;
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
}

function showSongDetails(song) {
    if (!GALLERY_ENABLE_DETAILED_VIEW) return;

    const modal = document.getElementById('song-detail-modal');
    const container = document.getElementById('song-details-container');
    if (!modal || !container) {
        console.error("Detailed view modal elements not found.");
        return;
    }

    // Use data from the provided song object (which should be from generatedSongs array)
    container.innerHTML = ''; // Clear previous

    const header = document.createElement('div');
    header.className = 'song-details-header';

    const title = document.createElement('h2');
    title.className = 'song-details-title';
    title.textContent = song.title || 'Untitled Song';

    const meta = document.createElement('div');
    meta.className = 'song-details-meta';
    const creationDate = song.created_at ? new Date(song.created_at).toLocaleDateString() : 'Unknown date';
    // Removed likes display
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
    } else {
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
    const history = song.status_history || taskData[song.task_id]?.status_history || [];
    if (history.length > 0) {
        let statusHtml = '<div class="song-details-status-history">';
        // Show latest first
        history.slice().reverse().forEach(status => {
            const timestamp = status.timestamp ? new Date(status.timestamp).toLocaleString() : 'Unknown time';
            statusHtml += `<div class="status-item status-${status.status.replace(/ /g, '_')}">
                <span class="status-timestamp">${timestamp}</span>
                <span class="status-text">${status.status}</span>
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
    const promptData = song.prompt_data || taskData[song.task_id]?.prompt_data;
    if (promptData && Object.keys(promptData).length > 0) {
        promptDataSection = `
            <div class="song-details-section">
                <h3>Generation Parameters</h3>
                <pre class="song-details-prompt-data">${JSON.stringify(promptData, null, 2)}</pre>
            </div>
        `;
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
        ${statusHistorySection}
        ${promptDataSection}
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
        throw new Error("API Key is missing. Please enter it in the Authentication section.");
    }

    const url = `${SONAUTO_API_BASE_URL}${endpoint}`;
    const options = {
        method: method,
        headers: {
            'Authorization': apiKey,
            // Content-Type is only needed for POST/PUT with a body
        },
    };

    if (payload && (method === 'POST' || method === 'PUT')) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(payload);
    }

    console.log(`Calling Sonauto API: ${method} ${url}`);
    if (payload) {
        // Avoid logging full base64
        const logPayload = { ...payload };
        if (logPayload.audio_base64) logPayload.audio_base64 = '<omitted>';
        console.log("Payload:", logPayload);
    }


    const response = await fetch(url, options);

    if (!response.ok) {
        let errorData = {
            message: `API request failed with status ${response.status}`,
            statusCode: response.status,
            detail: await response.text() // Attempt to get error body
        };
        try {
            // Try parsing detail as JSON if possible
            errorData.detail = JSON.parse(errorData.detail);
        } catch (e) { /* Ignore if detail is not JSON */ }

        console.error("API Error Response:", errorData);
        throw errorData; // Throw an object
    }

    // Handle successful response
    // Check Content-Type because status endpoint returns plain text
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
        return await response.json();
    } else {
        // For status endpoint, return the plain text status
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

            // Store task data immediately
            storeTaskData(taskId, type, payload);

            outputElement.textContent += `\n\nTask submitted successfully. Task ID: ${taskId}. Polling status...`;
            startStatusPolling(taskId); // Start polling for status
        } else {
             displayError(outputElement, { message: "API response did not include a task_id.", detail: responseData });
        }

    } catch (error) {
        // Error object thrown by callSonautoApi or fetch itself
        displayError(outputElement, error, true); // Mark as API error source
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
        console.log(`Polling already active for task ${taskId}.`);
        // Maybe refresh the display if user manually checks again
        checkStatus(taskId, true); // Force immediate check and display update
        return;
    }

    console.log(`Starting status polling for task: ${taskId}`);

    // Clear previous status display for this specific task ID
    if (statusTaskIdInput.value === taskId) {
         statusResponseOutput.textContent = 'Polling status...';
         statusUpdatesDiv.innerHTML = '';
         songLinksDiv.innerHTML = '';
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
    if (!activePolls[taskId]) {
        console.warn(`checkStatus called for task ${taskId}, but polling is not active.`);
        return; // Polling was stopped
    }

    activePolls[taskId].attempts++;
    console.log(`Checking status for task ${taskId} (Attempt ${activePolls[taskId].attempts})`);

    try {
        // Use the GET /generations/{task_id} endpoint which gives full details
        const statusData = await callSonautoApi(`/generations/${taskId}`, 'GET');

        // Store the status update locally
        if (typeof statusData === 'object' && statusData !== null && statusData.status) {
             storeStatusUpdate(taskId, statusData);
        }


        // Update UI only if this task is the one currently displayed in the status section OR forced
        if (statusTaskIdInput.value === taskId || forceUpdateDisplay) {
            displayResponse(statusResponseOutput, statusData);
            updateStatusDisplay(statusData, taskId); // Pass taskId for context
        }

        // Check for terminal state
        if (typeof statusData === 'object' && statusData !== null && (statusData.status === 'SUCCESS' || statusData.status === 'FAILURE')) {
            console.log(`Task ${taskId} reached final state: ${statusData.status}. Stopping polling.`);
            stopStatusPolling(taskId);

            if (statusData.status === 'SUCCESS') {
                // Add to gallery
                addSongToGallery(statusData, taskId);
            }
            // No need to return anything specific here
            return; // Stop further execution in this check
        }

        // Check max attempts
        if (activePolls[taskId] && activePolls[taskId].attempts >= MAX_POLLING_ATTEMPTS) {
             console.warn(`Task ${taskId} reached max polling attempts (${MAX_POLLING_ATTEMPTS}). Stopping polling.`);
             stopStatusPolling(taskId);
             // Update UI to show timeout only if this task is currently displayed
             if (statusTaskIdInput.value === taskId) {
                 statusUpdatesDiv.innerHTML += `<p style="color: orange;">Polling timed out after ${MAX_POLLING_ATTEMPTS} attempts.</p>`;
             }
             // Store a final "TIMEOUT" status?
             storeStatusUpdate(taskId, { status: "TIMEOUT", timestamp: new Date().toISOString(), error_message: "Polling timed out." });
        }

    } catch (error) {
        console.error(`Error checking status for task ${taskId}:`, error);
        // Update UI only if this task is currently displayed
        if (statusTaskIdInput.value === taskId) {
             displayError(statusResponseOutput, error, true);
             statusUpdatesDiv.innerHTML = `<p style="color: red;">Error fetching status updates. Check console.</p>`;
        }
        // Optionally stop polling after consecutive errors, or just let it time out
        // For simplicity, we'll let it time out based on MAX_POLLING_ATTEMPTS
    }
}

function stopStatusPolling(taskId) {
    if (activePolls[taskId]) {
        clearInterval(activePolls[taskId].intervalId);
        delete activePolls[taskId];
        console.log(`Stopped status polling for task: ${taskId}`);
    }
}

// --- Update Status Display (Called by checkStatus) ---
function updateStatusDisplay(data, taskId) {
    // data here is the full response from GET /generations/{task_id}

    // Clear previous links
    if (statusTaskIdInput.value === taskId) { // Only clear if it's the currently viewed task
        songLinksDiv.innerHTML = '';
    }

    const localTask = taskData[taskId];
    const history = localTask?.status_history || [];
    const currentStatus = (typeof data === 'object' && data?.status) ? data.status : 'UNKNOWN'; // Handle non-object response if API fails badly

    // Update status history display only if it's the currently viewed task
    if (statusTaskIdInput.value === taskId) {
        statusUpdatesDiv.innerHTML = ''; // Clear previous history display
        history.slice().reverse().forEach(update => {
            const p = document.createElement('p');
            p.classList.add(`status-${update.status.replace(/ /g, '_')}`);
            const timestamp = update.timestamp ? new Date(update.timestamp).toLocaleString() : 'Unknown time';
            p.textContent = `${timestamp}: ${update.status}`;
            if (update.status === 'FAILURE' && update.error_message) {
                 p.textContent += ` - ${update.error_message}`;
            } else if (update.status === 'TIMEOUT') {
                 p.textContent += ` - ${update.error_message || 'Polling timed out.'}`;
            }
            statusUpdatesDiv.appendChild(p);
        });
    }


    // Display song links if successful (and it's the currently viewed task)
    if (currentStatus === 'SUCCESS' && typeof data === 'object' && data?.song_paths && data.song_paths.length > 0) {
         if (statusTaskIdInput.value === taskId) {
            data.song_paths.forEach((url, index) => {
                const a = document.createElement('a');
                a.href = url;
                a.textContent = `Download/Play Song ${index + 1}`;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                songLinksDiv.appendChild(a);
            });
        }
    } else if (currentStatus === 'FAILURE' && statusTaskIdInput.value === taskId) {
        // Optionally display failure message more prominently if not already last in history
        const lastStatusElement = statusUpdatesDiv.querySelector('p:first-child');
        if (!lastStatusElement || !lastStatusElement.classList.contains('status-FAILURE')) {
            const p = document.createElement('p');
            p.classList.add('status-FAILURE');
            const errorMessage = (typeof data === 'object' && data?.error_message) ? data.error_message : 'Unknown error';
            p.textContent = `Task Failed. Reason: ${errorMessage}`;
            if (statusUpdatesDiv.firstChild) {
                statusUpdatesDiv.insertBefore(p, statusUpdatesDiv.firstChild);
            } else {
                statusUpdatesDiv.appendChild(p);
            }
        }
    }
}


// --- Task Data Storage (In-Memory) ---
function storeTaskData(taskId, type, payload) {
    if (!ENABLE_TASK_STORAGE) return;

    const promptData = {};
    if (STORE_PROMPT_DATA && payload) {
        PROMPT_DATA_FIELDS.forEach(field => {
            if (payload[field] !== undefined && payload[field] !== null) {
                 // Special handling for nested params if needed later
                if (field === 'extend_params') {
                    promptData[field] = {
                        side: payload.side,
                        crop_duration: payload.crop_duration,
                        audio_url: payload.audio_url, // Store original URL if used
                        duration: payload.extend_duration, // Map key
                        lyrics: payload.lyrics // Store original lyrics if any
                    }
                } else if (field === 'inpaint_params') {
                     promptData[field] = {
                         sections: payload.sections,
                         selection_crop: payload.selection_crop,
                         audio_url: payload.audio_url, // Store original URL if used
                         lyrics: payload.lyrics // Store original lyrics
                     }
                }
                 else if (field === 'tags' && Array.isArray(payload[field])) {
                    promptData[field] = [...payload[field]]; // Copy array
                 } else if (payload[field] !== 'omitted_for_storage') { // Avoid storing placeholder
                    promptData[field] = payload[field];
                 }
            }
        });
         // Ensure core fields are present even if null/empty in payload initially
         if (!promptData.tags) promptData.tags = payload.tags || DEFAULT_TAGS;
         if (!promptData.lyrics) promptData.lyrics = payload.lyrics || null;
         if (!promptData.prompt) promptData.prompt = payload.prompt || null;
    }

    taskData[taskId] = {
        type,
        status_history: [],
        prompt_data: promptData,
        // Store initial submission payload keys for reference, omitting base64
        tags: payload.tags || DEFAULT_TAGS, // Use optional chaining
        prompt: payload.prompt || '',
        lyrics: payload.lyrics || '',
        // created_at will be added when SUCCESS status is received from API
    };

    // Limit storage size
    const taskIds = Object.keys(taskData);
    if (taskIds.length > MAX_TASK_STORAGE) {
        const oldestTaskId = taskIds.sort((a,b) => taskData[a]?.status_history[0]?.timestamp - taskData[b]?.status_history[0]?.timestamp)[0] || taskIds[0]; // Try sorting by first status time
        if (taskData[oldestTaskId]) {
             stopStatusPolling(oldestTaskId); // Stop polling if removing active task data
             delete taskData[oldestTaskId];
             console.log(`Removed oldest task data (${oldestTaskId}) to limit memory.`);
        }
    }
}

function storeStatusUpdate(taskId, statusData) {
    if (!taskData[taskId] || !STORE_STATUS_HISTORY) return;

    const statusEntry = {
        status: statusData.status || 'UNKNOWN',
        timestamp: statusData.created_at || statusData.timestamp || new Date().toISOString(), // Prefer API timestamp
        error_message: statusData.error_message || null
    };

    const history = taskData[taskId].status_history;
    const lastStatus = history[history.length - 1];

    // Avoid flooding with identical statuses, but update timestamp
    if (lastStatus && lastStatus.status === statusEntry.status) {
        history[history.length - 1].timestamp = statusEntry.timestamp; // Update timestamp of last entry
    } else {
        history.push(statusEntry);
        // Limit history size
        if (history.length > MAX_STATUS_HISTORY) {
            history.shift(); // Remove oldest
        }
    }

     // Store final successful data details in main task object for gallery
    if (statusEntry.status === 'SUCCESS') {
        taskData[taskId].created_at = statusData.created_at; // Store final creation time
        taskData[taskId].song_paths = statusData.song_paths;
        // Update prompt_data with final values from API if they differ
        if (taskData[taskId].prompt_data) {
            if (statusData.lyrics) taskData[taskId].prompt_data.lyrics = statusData.lyrics;
            if (statusData.tags) taskData[taskId].prompt_data.tags = statusData.tags;
            if (statusData.prompt) taskData[taskId].prompt_data.prompt = statusData.prompt;
            if (statusData.seed) taskData[taskId].prompt_data.seed = statusData.seed;
             // Capture extend/inpaint params as returned by API
             if (statusData.extend_params) taskData[taskId].prompt_data.extend_params = statusData.extend_params;
             if (statusData.inpaint_params) taskData[taskId].prompt_data.inpaint_params = statusData.inpaint_params;
        }

    } else if (statusEntry.status === 'FAILURE') {
         taskData[taskId].error_message = statusData.error_message;
    }
}

// --- Add Song to Gallery ---
function addSongToGallery(apiResponseData, taskId) {
    const task = taskData[taskId];
    if (!task || !apiResponseData.song_paths || apiResponseData.song_paths.length === 0) {
        console.warn(`Cannot add song to gallery for task ${taskId}. Missing data.`);
        return;
    }

    // Check if already added (can happen if status is checked multiple times after success)
    if (generatedSongs.some(song => song.task_id === taskId)) {
         console.log(`Song for task ${taskId} already in gallery.`);
         return;
    }


    // Create a song object for the gallery (using stored + API data)
    // Assuming single song generation for simplicity here, take first path
    const song = {
        id: apiResponseData.id || taskId, // Use API ID if available
        task_id: taskId,
        title: task.prompt_data?.prompt || `Generated Song ${taskId.substring(0, 6)}`, // Use prompt or partial task ID
        audio_url: apiResponseData.song_paths[0],
        // Use final data from API response if available, fallback to stored prompt_data
        tags: apiResponseData.tags || task.prompt_data?.tags || [],
        lyrics: apiResponseData.lyrics || task.prompt_data?.lyrics || '',
        prompt: apiResponseData.prompt || task.prompt_data?.prompt || '', // Stored prompt
        created_at: apiResponseData.created_at || new Date().toISOString(),
        status_history: task.status_history || [],
        prompt_data: task.prompt_data || {}
    };

    // Add to the beginning of the array for newest first default
    generatedSongs.unshift(song);

    // Limit gallery size in memory
     if (generatedSongs.length > GALLERY_MAX_DISPLAY) {
         generatedSongs.pop(); // Remove the oldest song
     }


    console.log("Added song to gallery:", song);
    renderGallery(); // Re-render the gallery
}


// --- Event Listeners ---

// Tab Switching
tabButtons.forEach(button => {
    button.addEventListener('click', () => {
        const targetId = button.dataset.target;
        tabButtons.forEach(btn => btn.classList.remove('active'));
        tabContents.forEach(content => content.classList.remove('active'));
        button.classList.add('active');
        document.getElementById(targetId).classList.add('active');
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
        if (bitRateSelect.disabled) bitRateSelect.value = '';
    };
    formatSelect.addEventListener('change', updateBitrateState);
    updateBitrateState(); // Initial check
}
handleOutputFormatChange('generate-output-format', 'generate-output-bit-rate');
handleOutputFormatChange('extend-output-format', 'extend-output-bit-rate');
handleOutputFormatChange('inpaint-output-format', 'inpaint-output-bit-rate');

// Handle Audio Source Selection (URL vs Upload)
function handleAudioSourceChange(sourceSelectId, urlGroupId, uploadGroupId) {
    const sourceSelect = document.getElementById(sourceSelectId);
    const urlGroup = document.getElementById(urlGroupId);
    const uploadGroup = document.getElementById(uploadGroupId);
    if (!sourceSelect || !urlGroup || !uploadGroup) return;

    const updateSourceDisplay = () => {
        const isUrl = sourceSelect.value === 'url';
        urlGroup.style.display = isUrl ? 'block' : 'none';
        uploadGroup.style.display = isUrl ? 'none' : 'block';
         // Make URL/File input required/not required based on selection
        urlGroup.querySelector('input')?.toggleAttribute('required', isUrl);
        uploadGroup.querySelector('input')?.toggleAttribute('required', !isUrl);
    };
    sourceSelect.addEventListener('change', updateSourceDisplay);
    updateSourceDisplay(); // Initial state
}
handleAudioSourceChange('extend-audio-source', 'extend-audio-url-group', 'extend-audio-upload-group');
handleAudioSourceChange('inpaint-audio-source', 'inpaint-audio-url-group', 'inpaint-audio-upload-group');

// Generate Form Submission
generateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = generateResponseOutput;

    const tags = parseTags(document.getElementById('generate-tags').value);
    const lyrics = document.getElementById('generate-lyrics').value || null;
    const prompt = document.getElementById('generate-prompt').value || null;
    const instrumental = document.getElementById('generate-instrumental').checked;

    const payload = {
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('generate-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('generate-seed').value) || null,
        webhook_url: document.getElementById('generate-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('generate-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('generate-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('generate-output-bit-rate').value) || null
    };

    // Apply priority logic for tags/lyrics/prompt
    let paramsCount = 0;
    for (const param of GENERATION_PARAM_PRIORITY) {
        if (paramsCount >= MAX_CONTENT_PARAMS) break;
        if (param === "tags" && tags.length > 0) { payload.tags = tags; paramsCount++; }
        else if (param === "lyrics" && lyrics) { payload.lyrics = lyrics; paramsCount++; }
        else if (param === "prompt" && prompt) { payload.prompt = prompt; paramsCount++; }
    }

     // Ensure *something* is provided if not instrumental
    if (!instrumental && !payload.tags && !payload.lyrics && !payload.prompt) {
         alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental generation.");
         return;
    }
    // If instrumental, ensure no lyrics are sent
    if (instrumental && payload.lyrics) {
        delete payload.lyrics;
    }
    // If instrumental, only tags or prompt should be set (API rule)
    if (instrumental && payload.tags && payload.prompt) {
         // Keep only one based on some implicit priority (e.g., keep prompt, remove tags)
         delete payload.tags;
         console.warn("Instrumental generation: Both tags and prompt provided. Using prompt only.");
    }


    // Remove null/empty optional values before sending
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') delete payload[key];
    });

    submitTask('generate', payload, outputElement, generateForm);
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = extendResponseOutput;
    setFormEnabled(extendForm, false); // Disable button early

    const audioSource = document.getElementById('extend-audio-source').value;
    const audioUrlInput = document.getElementById('extend-audio-url');
    const audioFileInput = document.getElementById('extend-audio-file');
    let audioData = {};

    try {
        outputElement.textContent = 'Preparing audio...';
        if (audioSource === 'url') {
            if (!audioUrlInput.value) throw new Error("Audio URL is required.");
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files?.length) throw new Error("Audio File is required.");
            outputElement.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
             // Check file size (approximate, base64 is ~33% larger)
             const fileSizeMB = (audioData.audio_base64.length * 0.75) / (1024 * 1024);
             if (fileSizeMB > 40) {
                 throw new Error(`File size (${fileSizeMB.toFixed(1)}MB) exceeds 40MB limit after Base64 encoding.`);
             }
        }
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(extendForm, true);
        return;
    }

    const tags = parseTags(document.getElementById('extend-tags').value);
    const lyrics = document.getElementById('extend-lyrics').value || null;
    const prompt = document.getElementById('extend-prompt').value || null;
    const instrumental = document.getElementById('extend-instrumental').checked;
    const extendDuration = parseFloat(document.getElementById('extend-duration').value);

    if (isNaN(extendDuration) || extendDuration <= 0 || extendDuration > 85.0) {
        alert("Extend Duration must be a number between 0 (exclusive) and 85.0 seconds.");
        setFormEnabled(extendForm, true); return;
    }


    const payload = {
        ...audioData,
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('extend-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('extend-seed').value) || null,
        webhook_url: document.getElementById('extend-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('extend-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('extend-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('extend-output-bit-rate').value) || null,
        side: document.getElementById('extend-side').value,
        extend_duration: extendDuration,
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) || 0.0
    };

    // Apply priority logic for tags/lyrics/prompt
    let paramsCount = 0;
    for (const param of GENERATION_PARAM_PRIORITY) {
        if (paramsCount >= MAX_CONTENT_PARAMS) break;
        if (param === "tags" && tags.length > 0) { payload.tags = tags; paramsCount++; }
        else if (param === "lyrics" && lyrics) { payload.lyrics = lyrics; paramsCount++; }
        else if (param === "prompt" && prompt) { payload.prompt = prompt; paramsCount++; }
    }

     if (!instrumental && !payload.tags && !payload.lyrics && !payload.prompt) {
         alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental extension.");
         setFormEnabled(extendForm, true); return;
    }
     if (instrumental && payload.lyrics) { delete payload.lyrics; }
      if (instrumental && payload.tags && payload.prompt) { delete payload.tags; }


    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            // Don't delete crop_duration if empty, default is 0.0 handled by API or initial value
            if (key !== 'crop_duration') delete payload[key];
        }
    });

    // Pass form element for re-enabling button
    submitTask('extend', payload, outputElement, extendForm);
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const outputElement = inpaintResponseOutput;
     setFormEnabled(inpaintForm, false); // Disable button early


    const audioSource = document.getElementById('inpaint-audio-source').value;
    const audioUrlInput = document.getElementById('inpaint-audio-url');
    const audioFileInput = document.getElementById('inpaint-audio-file');
    let audioData = {};

     try {
        outputElement.textContent = 'Preparing audio...';
        if (audioSource === 'url') {
            if (!audioUrlInput.value) throw new Error("Audio URL is required.");
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files?.length) throw new Error("Audio File is required.");
            outputElement.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
             const fileSizeMB = (audioData.audio_base64.length * 0.75) / (1024 * 1024);
             if (fileSizeMB > 40) {
                 throw new Error(`File size (${fileSizeMB.toFixed(1)}MB) exceeds 40MB limit after Base64 encoding.`);
             }
        }
    } catch (error) {
        displayError(outputElement, error);
        setFormEnabled(inpaintForm, true);
        return;
    }


    const start = parseFloat(document.getElementById('inpaint-sections-start').value);
    const end = parseFloat(document.getElementById('inpaint-sections-end').value);
    const lyrics = document.getElementById('inpaint-lyrics').value; // Required by API

    if (isNaN(start) || isNaN(end) || start < 0 || end <= start) {
        alert("Please enter valid start and end times (seconds, end > start).");
        setFormEnabled(inpaintForm, true); return;
    }
    if (!lyrics) {
        alert("Lyrics are required for inpainting.");
        setFormEnabled(inpaintForm, true); return;
    }

    const tags = parseTags(document.getElementById('inpaint-tags').value);
    const prompt = document.getElementById('inpaint-prompt').value || null;
    const instrumental = document.getElementById('inpaint-instrumental').checked;

    const payload = {
        ...audioData,
        lyrics: lyrics, // Required
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('inpaint-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('inpaint-seed').value) || null,
        webhook_url: document.getElementById('inpaint-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('inpaint-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('inpaint-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('inpaint-output-bit-rate').value) || null,
        sections: [[start, end]], // API expects array of [start, end] arrays
        selection_crop: document.getElementById('inpaint-selection-crop').checked
    };

     // API: "must provide at least one of tags, lyrics, or prompt" - lyrics is always provided here.
     // API: "If tags or lyrics is left blank, then it will be generated by AI based on the prompt"
     // API: "Providing only lyrics or tags (without a prompt) is not supported" - No, this seems contradictory/unclear for inpaint where lyrics ARE required. Let's assume lyrics + (tags OR prompt) OR just lyrics is ok.
     // Let's prioritize prompt over tags if both are given, alongside the required lyrics.
    if (prompt) {
        payload.prompt = prompt;
        if (tags.length > 0) {
            console.warn("Inpainting: Both prompt and tags provided. Using prompt with lyrics.");
        }
    } else if (tags.length > 0) {
        payload.tags = tags;
    }
    // If neither prompt nor tags, we just send the required lyrics.

     // If instrumental, ensure lyrics are still sent (API requires them for inpaint) but maybe clear prompt/tags? Docs are unclear here. Let's send lyrics regardless.
     if (instrumental) {
         console.warn("Instrumental inpainting selected, but lyrics are still required and sent by the API definition.");
         // Decide whether to remove prompt/tags for instrumental inpaint. Let's keep them for now as API might use them for style.
          // if (payload.prompt) delete payload.prompt;
          // if (payload.tags) delete payload.tags;
     }


    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') delete payload[key];
    });

    submitTask('inpaint', payload, outputElement, inpaintForm);
});

// Status Checking Form
statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value.trim();
    if (!taskId) {
        alert("Please enter a Task ID.");
        return;
    }
    // Stop any previous polling first
    // stopStatusPolling(taskId); // Let startStatusPolling handle overlaps

    // Clear previous display for the *new* task ID being checked
    statusResponseOutput.textContent = 'Requesting status...';
    statusUpdatesDiv.innerHTML = '';
    songLinksDiv.innerHTML = '';

    startStatusPolling(taskId); // Start polling for the entered task ID
});

// Gallery Refresh and Sort
galleryRefreshButton.addEventListener('click', renderGallery);
gallerySortSelect.addEventListener('change', renderGallery);


// --- Initial Setup ---
function initializeApp() {
    // Activate the first tab
    if (tabButtons.length > 0) tabButtons[0].classList.add('active');
    if (tabContents.length > 0) tabContents[0].classList.add('active');

    // Configure attribution link
    configureAttributionLink();

    // Initial gallery render (will show empty message)
    renderGallery();

    // Setup detailed view modal if enabled
    if (GALLERY_ENABLE_DETAILED_VIEW) {
        initDetailedView();
    }

    console.log("Sonauto Frontend Initialized (Direct API Mode)");
}

function configureAttributionLink() {
    const link = document.getElementById('attribution-link');
    if (!link) return;

    link.innerHTML = ''; // Clear existing

    const logo = document.createElement('img');
    logo.src = '/sonauto.png'; // Assuming asset path is correct
    logo.alt = 'Sonauto Logo';
    logo.style.width = `${ATTRIBUTION_LOGO_WIDTH}px`;
    logo.style.height = 'auto';
    logo.style.marginRight = `${ATTRIBUTION_LOGO_MARGIN}px`;

    const text = document.createElement('span');
    text.textContent = ATTRIBUTION_TEXT;

    link.appendChild(logo);
    link.appendChild(text);

    // Apply styles from config
    link.style.backgroundColor = ATTRIBUTION_BACKGROUND_COLOR;
    link.style.color = ATTRIBUTION_TEXT_COLOR;
    link.style.fontSize = `${ATTRIBUTION_FONT_SIZE}px`;
    link.style.padding = ATTRIBUTION_PADDING;
    link.style.borderRadius = `${ATTRIBUTION_BORDER_RADIUS}px`;
    link.style.border = `${ATTRIBUTION_BORDER_WIDTH}px solid ${ATTRIBUTION_BORDER_COLOR}`;
    link.style.top = `${ATTRIBUTION_TOP_POSITION}px`;
    link.style.right = `${ATTRIBUTION_RIGHT_POSITION}px`;
    // Ensure other position properties are unset if needed
    link.style.position = 'fixed';
    link.style.zIndex = '1000';
    link.style.display = 'inline-flex';
    link.style.alignItems = 'center';
    link.style.textDecoration = 'none';
}


// --- Run Initialization ---
initializeApp();