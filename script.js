import {
    API_BASE_URL,
    DEFAULT_PROMPT_STRENGTH,
    WEBSOCKET_URL,
    STATUS_POLL_INTERVAL,
    DEFAULT_NUM_SONGS,
    DEFAULT_OUTPUT_FORMAT,
    SONG_COLLECTION_TYPE,
    GALLERY_ITEMS_PER_PAGE,
    STALE_TASK_CLEANUP_THRESHOLD
} from './config.js';
import { io } from "socket.io-client";

// --- Websim Database ---
const room = new WebsimSocket();
let currentGalleryPage = 1;
let allSongs = []; // Cache all songs for pagination

// --- Socket.IO Connection ---
let socket; // Declare socket variable

// --- DOM Elements ---
const apiKeyInput = document.getElementById('api-key');
const tabButtons = document.querySelectorAll('.tab-button');
const tabContents = document.querySelectorAll('.tab-content');

const generateForm = document.getElementById('generate-form');
const generateResponseArea = document.getElementById('generate-response'); // Parent div

const extendForm = document.getElementById('extend-form');
const extendAudioSourceSelect = document.getElementById('extend-audio-source');
const extendAudioUrlGroup = document.getElementById('extend-audio-url-group');
const extendAudioUploadGroup = document.getElementById('extend-audio-upload-group');
const extendResponseArea = document.getElementById('extend-response'); // Parent div

const inpaintForm = document.getElementById('inpaint-form');
const inpaintAudioSourceSelect = document.getElementById('inpaint-audio-source');
const inpaintAudioUrlGroup = document.getElementById('inpaint-audio-url-group');
const inpaintAudioUploadGroup = document.getElementById('inpaint-audio-upload-group');
const inpaintResponseArea = document.getElementById('inpaint-response'); // Parent div

const statusForm = document.getElementById('status-form');
const statusResponseArea = document.getElementById('status-response'); // Parent div for main status tab
const statusResponseOutput = statusResponseArea.querySelector('code');
const statusUpdatesDiv = document.getElementById('status-updates');
const songLinksDiv = document.getElementById('song-links');
const statusTaskIdInput = document.getElementById('status-task-id'); // Get the input field

const downloadBackendButton = document.getElementById('download-backend-button');

const galleryContent = document.getElementById('gallery-content');
const galleryPagination = document.getElementById('gallery-pagination');

// --- Helper Functions ---
function getApiKey() {
    return apiKeyInput.value.trim();
}

function displayResponse(outputElement, data) {
    if (outputElement) {
        outputElement.textContent = JSON.stringify(data, null, 2);
    } else {
        console.warn("Attempted to display response in a non-existent element.");
    }
}

function displayError(responseAreaDiv, errorData) {
    console.error("API/Socket Error:", errorData);
    const message = errorData.message || errorData.error || 'An unknown error occurred.';
    const detail = errorData.detail ? `\nDetail: ${JSON.stringify(errorData.detail)}` : '';
    const outputElement = responseAreaDiv?.querySelector('code');
    if (outputElement) {
        outputElement.textContent = `Error: ${message}${detail}`;
        // Clear associated status history and links on error
        const historyList = responseAreaDiv.querySelector('.status-updates-list');
        const linksList = responseAreaDiv.querySelector('.task-song-links');
        if (historyList) historyList.innerHTML = '<p style="color: red;">Task failed or encountered an error.</p>';
        if (linksList) linksList.innerHTML = '';
    } else {
        console.warn("Attempted to display error in a non-existent response area. Error:", message, detail);
    }
}

function parseTags(tagsString) {
    return tagsString.split(',').map(tag => tag.trim()).filter(tag => tag);
}

async function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const base64String = reader.result.split(',')[1];
            resolve(base64String);
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(file);
    });
}

// Store for associating task IDs with their original request payload and response area
// Structure: { taskId: { payload: {...}, responseAreaId: '...', timestamp: Date.now() } }
// Temp Structure during submission: { temp_responseAreaId: { payload: {...}, timestamp: Date.now() } }
let activeTasks = {};

// --- WebSocket Setup and Event Handling ---
function setupWebSocket() {
    if (socket && socket.connected) {
        socket.disconnect();
    }

    console.log(`Attempting to connect to WebSocket at ${WEBSOCKET_URL}...`);
    socket = io(WEBSOCKET_URL, {
        transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
        console.log('WebSocket connected successfully. ID:', socket.id);
    });

    socket.on('disconnect', (reason) => {
        console.log('WebSocket disconnected:', reason);
    });

    socket.on('connect_error', (error) => {
        console.error('WebSocket connection error:', error);
        displayError(generateResponseArea, { message: `WebSocket connection failed: ${error.message}. Ensure the backend proxy is running and accessible at ${WEBSOCKET_URL}. Check browser console for details.`});
    });

    // --- Task Submission Response Handling ---
    socket.on('task_response', (data) => {
        console.log('Received task_response:', data);
        let responseAreaId;
        let responseAreaDiv;
        switch (data.requestType) {
            case 'generate': responseAreaId = 'generate-response'; break;
            case 'extend': responseAreaId = 'extend-response'; break;
            case 'inpaint': responseAreaId = 'inpaint-response'; break;
            default: console.warn("Unknown task type in response:", data.requestType); return;
        }
        responseAreaDiv = document.getElementById(responseAreaId);
        const outputElement = responseAreaDiv?.querySelector('code');

        if (!outputElement) {
            console.warn(`Could not find output element for response area ID: ${responseAreaId}`);
            return;
        }

        displayResponse(outputElement, data.response);

        // Clear previous status history for this tab
        const historyList = responseAreaDiv?.querySelector('.status-updates-list');
        const linksList = responseAreaDiv?.querySelector('.task-song-links');
        if (historyList) historyList.innerHTML = '';
        if (linksList) linksList.innerHTML = '';

        // Retrieve the payload stored temporarily using the responseAreaId
        const tempKey = `temp_${responseAreaId}`;
        const tempTaskEntry = activeTasks[tempKey]; // Retrieve using temp key

        // If a task_id is returned, store association and request status updates
        if (data.response && data.response.task_id) {
            const taskId = data.response.task_id;

            if (tempTaskEntry) {
                activeTasks[taskId] = {
                    payload: tempTaskEntry.payload, // Get payload from temp entry
                    responseAreaId: responseAreaId, // Store the ID of the parent response div
                    timestamp: Date.now() // Use current time for the actual task entry
                };
                delete activeTasks[tempKey]; // Clean up temporary storage
                console.log(`Associated payload and response area ${responseAreaId} with taskId ${taskId}`, activeTasks[taskId]);

                // Automatically request status updates for this new task
                requestStatusUpdates(taskId); // Tell backend to start sending updates
            } else {
                console.warn(`Could not find temporary payload entry for ${tempKey} to associate with taskId ${taskId}`);
            }
        } else if (data.response && !data.response.task_id) {
             // Handle cases where task creation might fail immediately
             displayError(responseAreaDiv, { message: "Task creation failed or did not return a task ID.", detail: data.response });
             delete activeTasks[tempKey]; // Clean up temp storage
        }
    });

    // --- Status Update Handling ---
    socket.on('status_update', (data) => {
        console.log('Received status_update:', data);
        const taskId = data.taskId;
        const statusData = data.statusData;

        if (!taskId || !statusData) {
            console.warn("Received incomplete status update data:", data);
            return;
        }

        // --- Update the specific tab's status display if it's an active task ---
        const taskDetails = activeTasks[taskId];
        if (taskDetails && taskDetails.responseAreaId) {
            const responseAreaDiv = document.getElementById(taskDetails.responseAreaId);
            if (responseAreaDiv) {
                displayTaskStatusUpdate(responseAreaDiv, statusData);
            } else {
                console.warn(`Could not find response area div with ID: ${taskDetails.responseAreaId} for task ${taskId}`);
            }
        }

        // --- Update the main "Check Status" tab if it's the currently viewed task ---
        const currentTaskIdInForm = statusTaskIdInput.value;
        if (taskId === currentTaskIdInForm) {
            displayResponse(statusResponseOutput, statusData); // Update the main JSON display
            updateMainStatusDisplay(statusData); // Update the history/links in the main status tab
        }

        // --- Save to Database on Success or Cleanup on Final State ---
        if (statusData.status === 'SUCCESS') {
            if (taskDetails) {
                console.log(`Task ${taskId} succeeded. Saving to database with details:`, statusData, taskDetails.payload);
                saveSongToDatabase(statusData, taskDetails.payload); // Use payload from activeTasks
                delete activeTasks[taskId]; // Clean up after saving
            } else {
                console.warn(`Task ${taskId} succeeded but no tracked details found in activeTasks. Cannot save full details to DB, but attempting partial save.`);
                 saveSongToDatabase(statusData, null); // Save without original payload
            }
        } else if (statusData.status === 'FAILURE') {
            // Clean up failed task entry
            if (activeTasks[taskId]) {
                console.log(`Task ${taskId} failed. Removing from active tasks.`);
                delete activeTasks[taskId];
            }
        }
    });

    // --- API Error Handling ---
    socket.on('api_error', (errorData) => {
        console.error('Received API Error:', errorData);
        let responseAreaDiv; // The parent response div

        // Try to find the correct tab based on context or requestType
        const taskId = errorData.taskId;
        if (taskId && activeTasks[taskId] && activeTasks[taskId].responseAreaId) {
            responseAreaDiv = document.getElementById(activeTasks[taskId].responseAreaId);
        } else if (errorData.requestType) {
             // Fallback to requestType if taskId mapping isn't available
            switch (errorData.requestType) {
                case 'generate': responseAreaDiv = generateResponseArea; break;
                case 'extend': responseAreaDiv = extendResponseArea; break;
                case 'inpaint': responseAreaDiv = inpaintResponseArea; break;
                case 'status': responseAreaDiv = statusResponseArea; break; // Errors specifically from status requests go here
                default: responseAreaDiv = generateResponseArea; // Default display area
            }
        } else {
             responseAreaDiv = generateResponseArea; // Ultimate fallback
        }

        displayError(responseAreaDiv, errorData); // Use the centralized error display

        // Clean up associated active task if the error relates to a specific task
        if (taskId && activeTasks[taskId]) {
            console.warn(`API error related to task ${taskId}. Removing from active tasks.`);
            delete activeTasks[taskId];
        }
    });
}

// --- Function to Send Task Submission Requests via WebSocket ---
function submitTask(type, payload, responseAreaDiv) { // Takes the parent response div
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key.");
        return;
    }
    if (!socket || !socket.connected) {
        alert("WebSocket is not connected. Please ensure the backend is running and refresh the page.");
        return;
    }

    const outputElement = responseAreaDiv.querySelector('code');
    const historyList = responseAreaDiv.querySelector('.status-updates-list');
    const linksList = responseAreaDiv.querySelector('.task-song-links');

    // Clear previous output and history for this specific tab
    if (outputElement) outputElement.textContent = 'Sending request via WebSocket...';
    if (historyList) historyList.innerHTML = '';
    if (linksList) linksList.innerHTML = '';

    console.log(`Emitting '${type}_task':`, { apiKey: "key_hidden", payload }); // Avoid logging key

    // Store the payload temporarily, keyed by a temporary identifier based on the response area ID
    // This will be associated with the task_id when the 'task_response' comes back
    activeTasks[`temp_${responseAreaDiv.id}`] = { payload: payload, timestamp: Date.now() };

    socket.emit('submit_task', {
        type: type,
        apiKey: apiKey, // Send the key here
        payload: payload
    });
}

// --- Function to Tell Backend to Start/Switch Status Updates ---
function requestStatusUpdates(taskId) {
    const apiKey = getApiKey();
    if (!apiKey) {
        console.warn("API Key missing, cannot request status updates.");
        return;
    }
    if (!taskId) {
        console.warn("Task ID missing, cannot request status updates.");
        return;
    }
    if (!socket || !socket.connected) {
        console.warn("WebSocket is not connected, cannot request status updates.");
        return;
    }

    // When explicitly requesting from the Status Tab form, clear the main status display FIRST
    if (document.activeElement && document.activeElement.closest('form') === statusForm) {
        statusResponseOutput.textContent = 'Requesting status updates...';
        statusUpdatesDiv.innerHTML = '';
        songLinksDiv.innerHTML = '';
    }

    console.log(`Emitting 'get_status':`, { taskId });
    socket.emit('get_status', {
        apiKey: apiKey, // Send key for authentication
        taskId: taskId
    });
}

// --- Save Song to Database ---
async function saveSongToDatabase(statusData, originalPayload) {
    if (!statusData || !statusData.task_id || !statusData.song_paths || statusData.song_paths.length === 0) {
        console.error("Cannot save song: Missing required status data or song paths.", statusData);
        return;
    }

    const taskId = statusData.task_id;
    const songUrls = statusData.song_paths;

    console.log(`Saving ${songUrls.length} song(s) for task ${taskId} to collection '${SONG_COLLECTION_TYPE}'`);

    for (const url of songUrls) {
        const recordData = {
            taskId: taskId,
            songUrl: url,
            // Safely access payload properties, providing defaults or null
            prompt: originalPayload?.prompt || null,
            tags: originalPayload?.tags || [],
            lyrics: originalPayload?.lyrics || null,
            instrumental: originalPayload?.instrumental || false,
            seed: originalPayload?.seed || null,
            // Add other relevant fields from originalPayload if needed and available
        };

        try {
            const createdRecord = await room.collection(SONG_COLLECTION_TYPE).create(recordData);
            console.log("Song record created successfully:", createdRecord);
        } catch (error) {
            console.error("Error creating song record in database:", error, "Data:", recordData);
        }
    }
}

// --- Event Listeners ---

// Tab Switching
tabButtons.forEach(button => {
    button.addEventListener('click', () => {
        const targetId = button.dataset.target;
        tabButtons.forEach(btn => btn.classList.remove('active'));
        tabContents.forEach(content => content.classList.remove('active'));
        button.classList.add('active');
        document.getElementById(targetId)?.classList.add('active');
    });
});

// Enable/Disable Bit Rate Select based on Format
function handleOutputFormatChange(formatSelectId, bitRateSelectId) {
    const formatSelect = document.getElementById(formatSelectId);
    const bitRateSelect = document.getElementById(bitRateSelectId);
    if (formatSelect && bitRateSelect) {
        const updateBitRateState = () => {
            const selectedFormat = formatSelect.value;
            bitRateSelect.disabled = !(selectedFormat === 'mp3' || selectedFormat === 'm4a');
            if (bitRateSelect.disabled) {
                bitRateSelect.value = '';
            }
        };
        formatSelect.addEventListener('change', updateBitRateState);
        updateBitRateState(); // Initial check
    }
}
handleOutputFormatChange('generate-output-format', 'generate-output-bit-rate');
handleOutputFormatChange('extend-output-format', 'extend-output-bit-rate');
handleOutputFormatChange('inpaint-output-format', 'inpaint-output-bit-rate');

// Handle Audio Source Selection (URL vs Upload)
function handleAudioSourceChange(sourceSelectId, urlGroupId, uploadGroupId) {
    const sourceSelect = document.getElementById(sourceSelectId);
    const urlGroup = document.getElementById(urlGroupId);
    const uploadGroup = document.getElementById(uploadGroupId);

    if (sourceSelect && urlGroup && uploadGroup) {
        const updateVisibility = () => {
            const isUrl = sourceSelect.value === 'url';
            urlGroup.style.display = isUrl ? 'block' : 'none';
            uploadGroup.style.display = isUrl ? 'none' : 'block';
             // Clear the input that is hidden to avoid confusion
            if (isUrl) {
                 document.getElementById(uploadGroupId.replace('-group', '-file'))?.value = '';
            } else {
                 document.getElementById(urlGroupId.replace('-group', '-url'))?.value = '';
            }
        };
        sourceSelect.addEventListener('change', updateVisibility);
        updateVisibility(); // Initial state
    }
}
handleAudioSourceChange('extend-audio-source', 'extend-audio-url-group', 'extend-audio-upload-group');
handleAudioSourceChange('inpaint-audio-source', 'inpaint-audio-url-group', 'inpaint-audio-upload-group');

// Generate Form Submission
generateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
        tags: parseTags(document.getElementById('generate-tags').value),
        lyrics: document.getElementById('generate-lyrics').value || null,
        prompt: document.getElementById('generate-prompt').value || null,
        instrumental: document.getElementById('generate-instrumental').checked,
        prompt_strength: parseFloat(document.getElementById('generate-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('generate-seed').value) || null,
        webhook_url: document.getElementById('generate-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('generate-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('generate-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('generate-output-bit-rate').value) || null
    };

    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
             if (key === 'output_bit_rate' && isNaN(payload[key])) delete payload[key]; // Handle empty string for number
             else if (payload[key] === null && ['lyrics', 'prompt', 'seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
                 delete payload[key];
            }
        }
    });
    if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
        alert("Please provide at least one of: Tags, Lyrics, or Prompt.");
        return;
    }

    submitTask('generate', payload, generateResponseArea); // Pass response area div
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const audioSource = document.getElementById('extend-audio-source').value;
    const audioUrlInput = document.getElementById('extend-audio-url');
    const audioFileInput = document.getElementById('extend-audio-file');
    let audioData = {};
    const outputElement = extendResponseArea.querySelector('code'); // Target code element for loading msg

    try {
        if (audioSource === 'url') {
            if (!audioUrlInput.value) { alert("Please provide an Audio URL."); return; }
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files || audioFileInput.files.length === 0) { alert("Please select an audio file."); return; }
            if(outputElement) outputElement.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
            if(outputElement) outputElement.textContent = 'Audio file read. Sending request...';
        }
    } catch (error) {
        displayError(extendResponseArea, { message: `Error reading file: ${error.message}` });
        return;
    }

    const payload = {
        ...audioData,
        tags: parseTags(document.getElementById('extend-tags').value),
        lyrics: document.getElementById('extend-lyrics').value || null,
        prompt: document.getElementById('extend-prompt').value || null,
        instrumental: document.getElementById('extend-instrumental').checked,
        prompt_strength: parseFloat(document.getElementById('extend-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('extend-seed').value) || null,
        webhook_url: document.getElementById('extend-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('extend-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('extend-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('extend-output-bit-rate').value) || null,
        side: document.getElementById('extend-side').value,
        extend_duration: parseFloat(document.getElementById('extend-duration').value) || null,
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) || 0.0 // Default 0.0
    };
    if (payload.extend_duration === null) { alert("Please specify Extend Duration."); return; }
    if (payload.extend_duration < 0 || payload.extend_duration > 85.0) { alert("Extend Duration must be between 0 and 85.0 seconds."); return; }

    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
             if (key === 'output_bit_rate' && isNaN(payload[key])) delete payload[key];
             else if (payload[key] === null && ['lyrics', 'prompt', 'seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
                 delete payload[key];
             }
        }
    });
    if (!payload.instrumental && !payload.tags?.length && !payload.lyrics && !payload.prompt) { alert("Please provide Tags, Lyrics, or Prompt for non-instrumental extension."); return; }

    submitTask('extend', payload, extendResponseArea); // Pass response area div
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const audioSource = document.getElementById('inpaint-audio-source').value;
    const audioUrlInput = document.getElementById('inpaint-audio-url');
    const audioFileInput = document.getElementById('inpaint-audio-file');
    let audioData = {};
    const outputElement = inpaintResponseArea.querySelector('code'); // Target code element

    try {
        if (audioSource === 'url') {
            if (!audioUrlInput.value) { alert("Please provide an Audio URL."); return; }
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files || audioFileInput.files.length === 0) { alert("Please select an audio file."); return; }
             if(outputElement) outputElement.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
             if(outputElement) outputElement.textContent = 'Audio file read. Sending request...';
        }
    } catch (error) {
        displayError(inpaintResponseArea, { message: `Error reading file: ${error.message}` });
        return;
    }

    const start = parseFloat(document.getElementById('inpaint-sections-start').value);
    const end = parseFloat(document.getElementById('inpaint-sections-end').value);
    const lyrics = document.getElementById('inpaint-lyrics').value;

    if (isNaN(start) || isNaN(end) || start < 0 || end <= start) { alert("Please enter valid start/end times (end > start >= 0)."); return; }
    if (!lyrics) { alert("Lyrics are required for inpainting."); return; }

    const payload = {
        ...audioData,
        tags: parseTags(document.getElementById('inpaint-tags').value),
        lyrics: lyrics, // Required
        prompt: document.getElementById('inpaint-prompt').value || null,
        instrumental: document.getElementById('inpaint-instrumental').checked,
        prompt_strength: parseFloat(document.getElementById('inpaint-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('inpaint-seed').value) || null,
        webhook_url: document.getElementById('inpaint-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('inpaint-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('inpaint-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('inpaint-output-bit-rate').value) || null,
        sections: [[start, end]],
        selection_crop: document.getElementById('inpaint-selection-crop').checked
    };

    Object.keys(payload).forEach(key => {
       if (payload[key] === null || payload[key] === '') {
            if (key === 'output_bit_rate' && isNaN(payload[key])) delete payload[key];
            else if (payload[key] === null && ['prompt', 'seed', 'webhook_url', 'output_bit_rate', 'tags'].includes(key)) { // 'tags' can be empty array, but not null
                delete payload[key];
            }
        }
    });

    submitTask('inpaint', payload, inpaintResponseArea); // Pass response area div
});

// --- Status Checking Form Submission ---
statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value.trim();
     const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key to check status.");
        return;
    }
    if (!taskId) {
        alert("Please enter a Task ID to check status.");
        return;
    }
    // requestStatusUpdates handles clearing the main status display
    requestStatusUpdates(taskId);
});

// --- Status Display Update Function (for the main Status Tab) ---
function updateMainStatusDisplay(data) {
    // This specifically updates the dedicated Status Tab's history/links
    statusUpdatesDiv.innerHTML = ''; // Clear previous history
    songLinksDiv.innerHTML = ''; // Clear old links

    const statusHistory = data.status_history || [{ status: data.status, timestamp: new Date().toISOString() }];

    statusHistory.slice().reverse().forEach(update => {
        const p = document.createElement('p');
        p.classList.add(`status-${update.status.replace(/ /g, '_')}`);
        const timestamp = new Date(update.timestamp).toLocaleString();
        p.textContent = `${timestamp}: ${update.status}`;
        statusUpdatesDiv.appendChild(p);
    });

    if (data.status === 'SUCCESS' && data.song_paths?.length > 0) {
        data.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download Song ${index + 1}`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            songLinksDiv.appendChild(a);
        });
    } else if (data.status === 'FAILURE') {
        const p = document.createElement('p');
        p.classList.add('status-FAILURE');
        p.textContent = `Task Failed. Reason: ${data.error_message || 'Unknown error'}`;
        if (statusUpdatesDiv.firstChild) {
            statusUpdatesDiv.insertBefore(p, statusUpdatesDiv.firstChild);
        } else {
            statusUpdatesDiv.appendChild(p);
        }
    }
}

// --- Status Display Update Function (for specific task tabs) ---
function displayTaskStatusUpdate(responseAreaDiv, statusData) {
    const outputElement = responseAreaDiv.querySelector('code');
    const historyList = responseAreaDiv.querySelector('.status-updates-list');
    const linksList = responseAreaDiv.querySelector('.task-song-links');

    if (!historyList || !linksList) {
        console.warn("Missing status history or links elements in response area:", responseAreaDiv.id);
        return;
    }

    // Update the main JSON display in the tab
    if (outputElement) {
        outputElement.textContent = JSON.stringify(statusData, null, 2);
    }

    // Create/Update history container if needed
    if (!historyList) {
        historyList = document.createElement('div');
        historyList.className = 'task-status-history'; // Or similar class
        const heading = document.createElement('h4');
        heading.textContent = 'Task Status History:';
        historyList.appendChild(heading);
        const listElement = document.createElement('div'); // Use a div to hold the paragraphs
        listElement.className = 'status-updates-list';
        historyList.appendChild(listElement);
        responseAreaDiv.appendChild(historyList); // Append the whole history section
    }

    // Create/Update links container if needed
    if (!linksList) {
        linksList = document.createElement('div');
        linksList.className = 'task-song-links';
        responseAreaDiv.appendChild(linksList);
    }

    // Target the actual list inside the history container
    const actualHistoryListElement = historyList.querySelector('.status-updates-list') || historyList; // Fallback if structure is simpler


    // Update the status history list for this specific task
    actualHistoryListElement.innerHTML = ''; // Clear previous history within the tab
    const statusHistory = statusData.status_history || [{ status: statusData.status, timestamp: new Date().toISOString() }];

    statusHistory.slice().reverse().forEach(update => {
        const p = document.createElement('p');
        // Reuse status classes from style.css
        p.classList.add(`status-${update.status.replace(/ /g, '_')}`);
        const timestamp = new Date(update.timestamp).toLocaleString();
        p.textContent = `${timestamp}: ${update.status}`;
        actualHistoryListElement.appendChild(p);
    });

    // Update song links if successful
    linksList.innerHTML = ''; // Clear previous links
    if (statusData.status === 'SUCCESS' && statusData.song_paths?.length > 0) {
        statusData.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download Song ${index + 1}`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            linksList.appendChild(a);
        });
    } else if (statusData.status === 'FAILURE') {
        const p = document.createElement('p');
        p.classList.add('status-FAILURE'); // Use style.css class
        p.style.fontWeight = 'bold'; // Explicit style reinforcement
        p.style.color = '#721c24';
        p.textContent = `Task Failed. Reason: ${statusData.error_message || 'Unknown error'}`;
         // Prepend failure message in history list for visibility
        if (actualHistoryListElement.firstChild) {
            actualHistoryListElement.insertBefore(p, actualHistoryListElement.firstChild);
        } else {
            actualHistoryListElement.appendChild(p);
        }
    }
}

// --- Download Backend ---
downloadBackendButton.addEventListener('click', async () => {
    const zip = new JSZip();
    // Add Python backend file (app.py) - UPDATED FOR SOCKETIO
    const appPyContent = `
from flask import Flask, request as flask_request, jsonify
from flask_socketio import SocketIO, emit, join_room, leave_room, disconnect
from flask_cors import CORS
import requests
import os
import logging
import threading
import time
from engineio.payload import Payload

# Increase payload size limit for Engine.IO (Socket.IO's transport layer)
Payload.max_decode_packets = 500 # Allow larger base64 uploads

app = Flask(__name__)
CORS(app) # Allow requests from frontend domain for HTTP (download button)
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading', max_http_buffer_size=50 * 1024 * 1024) # Allow all origins for WebSocket, increase buffer size for base64

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

# --- Configuration ---
SONAUTO_API_BASE = "https://api.sonauto.ai/v1"
# Read poll interval from environment or use default (fallback to 5 seconds)
STATUS_POLL_INTERVAL_SECONDS = int(os.environ.get('STATUS_POLL_INTERVAL', 5000)) / 1000.0

# Store active status polling threads: {client_sid: {task_id: thread_object}}
active_status_polls = {}
poll_lock = threading.Lock() # To safely modify the active_status_polls dict

# --- Helper Function for Sonauto API Calls ---
def call_sonauto_api(endpoint, method='POST', api_key=None, payload=None, task_id=None):
    """Makes a call to the Sonauto API."""
    if not api_key:
        return {"error": "API key missing"}, 401

    # Ensure 'Bearer ' prefix, handle potential double prefixing
    if not api_key.startswith('Bearer '):
        api_key_header = f'Bearer {api_key}'
    else:
        api_key_header = api_key # Already has prefix

    headers = {"Authorization": api_key_header}
    url = f"{SONAUTO_API_BASE}{endpoint}"
    if task_id:
        url = f"{SONAUTO_API_BASE}/generations/{task_id}" # Status check URL

    try:
        logging.info(f"Calling Sonauto API: {method} {url}")
        if method == 'POST':
            headers["Content-Type"] = "application/json"
            response = requests.post(url, json=payload, headers=headers)
        elif method == 'GET':
            response = requests.get(url, headers=headers)
        else:
            return {"error": "Unsupported HTTP method"}, 405

        response.raise_for_status() # Raise HTTPError for bad responses (4xx or 5xx)
        return response.json(), response.status_code

    except requests.exceptions.RequestException as e:
        logging.error(f"Error calling Sonauto API ({url}): {e}")
        error_detail = "Error connecting to Sonauto API."
        status_code = 503 # Service Unavailable
        if e.response is not None:
            status_code = e.response.status_code
            try:
                # Try to parse JSON detail first
                error_data = e.response.json()
                error_detail = error_data.get('detail', error_detail)
                # Handle FastAPI validation errors specifically (if detail is a list)
                if isinstance(error_detail, list):
                    try:
                        error_detail = "; ".join([f"{d.get('loc', ['unknown'])[-1]}: {d.get('msg', 'Validation error')}" for d in error_detail])
                    except Exception:
                        error_detail = str(error_detail) # Fallback for list format
                elif not isinstance(error_detail, str):
                    error_detail = str(error_detail) # Fallback for non-string detail

            except ValueError: # If response is not JSON
                error_detail = e.response.text
                if not error_detail: # Handle empty response body
                     error_detail = f"Received status code {status_code}"

        # Construct error response for frontend
        error_response = {"error": "Sonauto API error", "detail": error_detail}
        # Include original request info if possible (helpful for debugging)
        # Be careful not to leak sensitive info if logging/returning payload
        # error_response['request_details'] = {'method': method, 'url': url}
        return error_response, status_code

    except Exception as e:
        logging.exception(f"Unexpected error during Sonauto API call ({url}).")
        return {"error": "Internal server error", "detail": str(e)}, 500


# --- Status Polling Background Task ---
def poll_status_task(sid, api_key, task_id):
    """Polls Sonauto status for a task_id and emits updates to the client."""
    logging.info(f"[SID: {sid}] Starting status polling for task: {task_id}")
    last_status = None
    consecutive_errors = 0
    max_errors = 3 # Stop polling after this many consecutive errors

    while True:
        # Check if this task should still be polled for this client
        with poll_lock:
            should_stop_polling = False
            if sid not in active_status_polls or task_id not in active_status_polls.get(sid, {}):
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (client disconnected or requested stop).")
                should_stop_polling = True

            # Check if the thread object itself is marked for stop (another way to signal stop)
            current_thread = threading.current_thread()
            if getattr(current_thread, "should_stop", False):
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (thread marked to stop).")
                should_stop_polling = True

            if should_stop_polling:
                break # Exit the loop

        status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)

        if status_code >= 400:
            error_msg = status_data.get('detail', status_data.get('error', 'Unknown error'))
            logging.error(f"[SID: {sid}] Error fetching status for task {task_id}: {status_code} - {error_msg}")
            consecutive_errors += 1
            # Emit error to client
            socketio.emit('api_error', {
                'message': f"Failed to fetch status for task {task_id}",
                'detail': status_data, # Send back the error structure from call_sonauto_api
                'statusCode': status_code,
                'requestType': 'status',
                'context': 'status_polling',
                'taskId': task_id
            }, to=sid)
            if consecutive_errors >= max_errors:
                logging.warning(f"[SID: {sid}] Stopping polling for task {task_id} due to {max_errors} consecutive errors.")
                break # Stop polling after too many errors
            time.sleep(STATUS_POLL_INTERVAL_SECONDS * (consecutive_errors + 1)) # Exponential backoff slightly
            continue # Try again after delay

        # Reset error count on success
        consecutive_errors = 0

        current_status = status_data.get('status')
        logging.info(f"[SID: {sid}] Status for task {task_id}: {current_status}")

        # Emit full update each time
        socketio.emit('status_update', {
            'taskId': task_id,
            'statusData': status_data
        }, to=sid)
        last_status = current_status

        # Stop polling if task is finished (SUCCESS or FAILURE)
        if current_status in ['SUCCESS', 'FAILURE']:
            logging.info(f"[SID: {sid}] Task {task_id} reached final state: {current_status}. Stopping polling.")
            break

        # Wait before next poll
        time.sleep(STATUS_POLL_INTERVAL_SECONDS)

    # Clean up after loop finishes or breaks
    stop_polling_for_task(sid, task_id)
    logging.info(f"[SID: {sid}] Polling thread finished for task: {task_id}")

def stop_polling_for_task(sid, task_id):
    """Safely remove a task from the polling dictionary."""
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            thread_to_stop = active_status_polls[sid].pop(task_id, None)
            if not active_status_polls.get(sid): # Remove SID entry if no more tasks for this client
                active_status_polls.pop(sid, None) # Use pop with default to avoid KeyError if already removed
            logging.info(f"[SID: {sid}] Removed task {task_id} from active polls.")
            # Signal the thread to stop (optional, as it checks naturally)
            if thread_to_stop:
                setattr(thread_to_stop, "should_stop", True)

def stop_all_polling_for_client(sid):
    """Stop all polling threads for a disconnecting client."""
    with poll_lock:
        if sid in active_status_polls:
            client_tasks = active_status_polls.pop(sid, {}) # Remove client entry and get their tasks
            task_ids = list(client_tasks.keys())
            logging.info(f"[SID: {sid}] Stopping all ({len(task_ids)}) polling threads for disconnecting client.")
            for task_id, thread_to_stop in client_tasks.items():
                if thread_to_stop:
                    setattr(thread_to_stop, "should_stop", True) # Signal thread to stop

# --- SocketIO Event Handlers ---

@socketio.on('connect')
def handle_connect():
    sid = flask_request.sid
    logging.info(f"Client connected: {sid}")
    # emit('message', {'data': 'Connected to backend proxy!', 'sid': sid}) # Optional: confirmation message

@socketio.on('disconnect')
def handle_disconnect():
    sid = flask_request.sid
    logging.info(f"Client disconnected: {sid}")
    # Stop any status polling threads associated with this client
    stop_all_polling_for_client(sid)

@socketio.on('submit_task')
def handle_submit_task(data):
    """Handles generate, extend, and inpaint requests."""
    sid = flask_request.sid
    api_key = data.get('apiKey')
    payload = data.get('payload')
    task_type = data.get('type') # 'generate', 'extend', 'inpaint'

    logging.info(f"[SID: {sid}] Received 'submit_task'. Type: {task_type}")

    if not api_key or not payload or not task_type:
        logging.warning(f"[SID: {sid}] Invalid 'submit_task' data.")
        emit('api_error', {'message': 'Invalid request data.', 'requestType': task_type}, to=sid)
        return

    endpoint_map = {'generate': '/generations', 'extend': '/generations/extend', 'inpaint': '/generations/inpaint'}
    endpoint = endpoint_map.get(task_type)

    if not endpoint:
        logging.warning(f"[SID: {sid}] Unknown task type: {task_type}")
        emit('api_error', {'message': f"Unknown task type: {task_type}", 'requestType': task_type}, to=sid)
        return

    # call_sonauto_api handles the 'Bearer ' prefix internally now
    response_data, status_code = call_sonauto_api(endpoint, method='POST', api_key=api_key, payload=payload)

    // Send response/error back to the specific client
    if (status_code < 400) {
        task_id = response_data.get('task_id')
        logging.info(f"[SID: {sid}] Task '{task_type}' submitted successfully. Task ID: {task_id}")
        emit('task_response', {'requestType': task_type, 'response': response_data}, to=sid)
        // Automatically start status polling if task_id received
        if (task_id) {
            # Pass sid explicitly because we are not in a request context for the target function
            handle_get_status({'apiKey': api_key, 'taskId': task_id}, sid_override=sid)
        }
    } else {
        logging.error(f"[SID: {sid}] Task '{task_type}' submission failed. Status: {status_code}, Response: {response_data}")
        emit('api_error', {
            'message': f"API call failed for {task_type}",
            'detail': response_data.get('detail', 'No details provided.'), # Use detail from error response
            'error': response_data.get('error'),
            'statusCode': status_code,
            'requestType': task_type
        }, to=sid)
    }

@socketio.on('get_status')
def handle_get_status(data, sid_override=None):
    """Handles status check requests and starts/manages polling."""
    sid = sid_override or flask_request.sid # Use override if called internally (e.g., after submit_task)
    task_id = data.get('taskId')
    api_key = data.get('apiKey')

    logging.info(f"[SID: {sid}] Received 'get_status' request for task: {task_id}")

    if not api_key or not task_id:
        logging.warning(f"[SID: {sid}] Invalid 'get_status' data.")
        emit('api_error', {'message': 'Invalid status request data (missing key or task ID).', 'requestType': 'status', 'taskId': task_id}, to=sid)
        return

    # Check if polling is already active for this task/client
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            # Optionally, fetch and send the *very latest* status immediately upon explicit request,
            # even if polling is active, as the client might have missed updates.
            logging.info(f"[SID: {sid}] Polling already active for task {task_id}. Fetching latest status on demand.")
            # Perform a one-off fetch without starting a new thread
            status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)
            if (status_code < 400) {
                 socketio.emit('status_update', {'taskId': task_id, 'statusData': status_data}, to=sid)
            } else:
                 socketio.emit('api_error', {
                    'message': f"Failed to fetch current status for task {task_id}",
                    'detail': status_data, 'statusCode': status_code, 'requestType': 'status', 'context': 'status_ondemand', 'taskId': task_id
                 }, to=sid)
            return # Don't start a new thread

    # If not already polling, start a new polling thread
    logging.info(f"[SID: {sid}] Initiating new polling thread for task: {task_id}")
    # Pass the original api_key from the request, call_sonauto_api will handle prefix
    poll_thread = threading.Thread(target=poll_status_task, args=(sid, api_key, task_id), daemon=True)

    # Store the thread object before starting
    with poll_lock:
        if sid not in active_status_polls:
            active_status_polls[sid] = {}
        active_status_polls[sid][task_id] = poll_thread

    poll_thread.start()
    # The thread will fetch and emit the first status update.

# --- Simple HTTP Route for Health Check / Info ---
@app.route('/')
def index():
    with poll_lock: # Access shared dict safely
        active_polls_count = sum(len(tasks) for tasks in active_status_polls.values())
        client_count = len(active_status_polls)
    return jsonify({
        "message": "Sonauto Backend Proxy Running (WebSocket Ready)",
        "status_polling_interval_seconds": STATUS_POLL_INTERVAL_SECONDS,
        "websocket_buffer_size_limit": f"{socketio.max_http_buffer_size / (1024*1024):.1f} MB",
        "connected_clients_tracking_tasks": client_count,
        "active_task_status_polls_total": active_polls_count
    })

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    logging.info(f"Starting Flask-SocketIO server on host 0.0.0.0, port {port}")
    # use_reloader=False is important for stability with threads/sockets
    socketio.run(app, host='0.0.0.0', port=port, debug=False, use_reloader=False, allow_unsafe_werkzeug=True)
    `;
    zip.file("app.py", appPyContent);

    // Add requirements.txt - UPDATED
    const requirementsContent = `
Flask>=2.0
requests>=2.25
Flask-Cors>=3.0
Flask-SocketIO>=5.3 # Use a recent version
python-engineio>=4.8 # Required by Flask-SocketIO
python-socketio>=5.10 # Required by Flask-SocketIO
Werkzeug>=2.0 # Often needed with specific Flask/SocketIO versions
# Add 'simple-websocket' if needed for specific production deployments (e.g., gunicorn with gevent)
# simple-websocket>=0.10.0
`;
    zip.file("requirements.txt", requirementsContent);

    // Add a README - UPDATED
    const readmeContent = `
# Sonauto API Backend Proxy (WebSocket Enabled)

This Python Flask server acts as a proxy between the frontend UI and the official Sonauto API (https://api.sonauto.ai), using WebSockets for real-time communication.

## Features

*   Proxies Generate, Extend, and Inpaint requests to Sonauto.
*   Uses WebSockets (Socket.IO) for communication with the frontend.
*   Handles API key authentication passed from the frontend via WebSocket messages.
*   Receives Task IDs from Sonauto and automatically starts polling the Sonauto status endpoint in the background *per client*.
*   Pushes status updates back to the specific frontend client via WebSockets in real-time.
*   Stops polling for a client if they disconnect or request status for a different task.
*   Handles Base64 audio uploads for Extend/Inpaint via WebSocket messages (increased buffer size).
*   Includes a simple HTTP endpoint \`/\` for health checks/info.
*   Provides a downloadable .zip package for easy setup.

## Setup

1.  **Ensure Python is installed:** You need Python 3.7+ installed on your system.
2.  **Create a virtual environment (recommended):**
    \`\`\`bash
    python -m venv venv
    source venv/bin/activate  # On Windows use \`venv\\Scripts\\activate\`
    \`\`\`
3.  **Install dependencies:**
    \`\`\`bash
    pip install -r requirements.txt
    \`\`\`

## Running the Server

\`\`\`bash
python app.py
\`\`\`

By default, the server will run on \`http://0.0.0.0:5000\`. It listens on \`0.0.0.0\` so it can be accessed from other devices on your local network. The server handles both standard HTTP requests (like the root path \`/\`) and WebSocket connections.

*Important:* The \`use_reloader=False\` flag is set when running directly. If you use a different runner like Gunicorn, ensure you configure it appropriately for WebSocket support (e.g., using \`geventwebsocket.gunicorn.workers.GeventWebSocketWorker\` if using gevent).

## Frontend Configuration

1.  Make sure the frontend code (HTML/CSS/JS) is served (e.g., using a simple HTTP server, or just opening \`index.html\` might work depending on browser security settings for WebSocket connections to localhost).
2.  In the \`config.js\` file of the frontend, ensure the \`WEBSOCKET_URL\` points to your running backend server (including the correct protocol \`ws://\` or \`wss://\` if using SSL). The default is usually \`ws://127.0.0.1:5000\`.
    \`\`\`javascript
    /* @tweakable WebSocket URL for real-time communication */
    export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Or your server's address
    \`\`\`
3.  Open the frontend \`index.html\` in your browser. Enter your Sonauto API key in the Authentication section.
4.  Use the forms to make requests. The requests will be sent via WebSocket to your local Python server, which will then call the Sonauto API using your key and push status updates back to *your browser tab*. Status updates will appear both in the tab where the request originated and in the main "Check Status" tab if you enter the Task ID there.

## Security Note

This proxy server expects the Sonauto API key to be sent with each WebSocket message. While convenient for this example, be aware that the key is still handled by the client-side JavaScript. For higher security applications, consider implementing server-side API key management where the key never leaves the backend.
`;
    zip.file("README.md", readmeContent);


    try {
        downloadBackendButton.textContent = "Generating Zip...";
        downloadBackendButton.disabled = true;
        const content = await zip.generateAsync({ type: "blob" });
        saveAs(content, "sonauto_backend_proxy_websocket.zip");
    } catch (error) {
        console.error("Error generating zip file:", error);
        alert("Failed to generate backend zip file.");
    } finally {
        downloadBackendButton.textContent = "Download Backend (.zip)";
        downloadBackendButton.disabled = false;
    }
});

// --- Gallery Rendering ---
function renderGalleryPage(pageNumber) {
    currentGalleryPage = pageNumber;
    const startIndex = (pageNumber - 1) * GALLERY_ITEMS_PER_PAGE;
    const endIndex = startIndex + GALLERY_ITEMS_PER_PAGE;
    const songsToDisplay = allSongs.slice(startIndex, endIndex); // Use the cached & sorted list

    galleryContent.innerHTML = ''; // Clear previous items

    if (songsToDisplay.length === 0 && pageNumber === 1) {
        galleryContent.innerHTML = '<p>No songs generated yet. Generate some music!</p>';
    } else if (songsToDisplay.length === 0 && pageNumber > 1) {
        galleryContent.innerHTML = '<p>No more songs to display.</p>';
    } else {
        songsToDisplay.forEach(song => {
            const item = document.createElement('div');
            item.className = 'song-item';

            // Basic escaping function
            const escapeHTML = (str) => str ? String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;') : '';

            const promptText = escapeHTML(song.prompt);
            const tagsText = Array.isArray(song.tags) ? escapeHTML(song.tags.join(', ')) : '';
            const lyricsSnippet = escapeHTML(song.lyrics ? song.lyrics.substring(0, 100) + (song.lyrics.length > 100 ? '...' : '') : '');
            const creatorUsername = escapeHTML(song.username);
            const createdAt = song.created_at ? new Date(song.created_at).toLocaleString() : 'Unknown time';
            const taskId = escapeHTML(song.taskId);

            item.innerHTML = `
                <div class="song-creator">
                    <img src="https://images.websim.ai/avatar/${creatorUsername}" alt="${creatorUsername}'s avatar" loading="lazy" onerror="this.style.display='none'">
                    <span>${creatorUsername}</span>
                    <span class="song-timestamp">${createdAt}</span>
                 </div>
                <div class="song-details">
                    ${promptText ? `<p><strong>Prompt:</strong> ${promptText}</p>` : ''}
                    ${tagsText ? `<p><strong>Tags:</strong> ${tagsText}</p>` : ''}
                    ${lyricsSnippet ? `<p><strong>Lyrics:</strong> ${lyricsSnippet}</p>` : ''}
                    ${song.instrumental ? `<p><strong>Instrumental</strong></p>` : ''}
                 </div>
                <audio controls src="${song.songUrl}" preload="metadata"></audio>
                <p class="song-taskid" title="${taskId}">Task ID: ${taskId.substring(0, 15)}...</p>
            `;
            // Add click listener to copy full task ID
            const taskIdElement = item.querySelector('.song-taskid');
            if (taskIdElement) {
                taskIdElement.style.cursor = 'pointer';
                taskIdElement.addEventListener('click', () => {
                    navigator.clipboard.writeText(taskId).then(() => {
                         alert(`Task ID copied to clipboard: ${taskId}`);
                    }).catch(err => {
                        console.error('Failed to copy task ID: ', err);
                        alert('Failed to copy task ID.');
                    });
                });
            }

            galleryContent.appendChild(item);
        });
    }
    renderPaginationControls();
}

function renderPaginationControls() {
    galleryPagination.innerHTML = ''; // Clear previous controls
    const totalPages = Math.ceil(allSongs.length / GALLERY_ITEMS_PER_PAGE);

    if (totalPages <= 1) {
        return; // No pagination needed
    }

    const createButton = (text, page, isDisabled) => {
        const button = document.createElement('button');
        button.textContent = text;
        button.disabled = isDisabled;
        button.addEventListener('click', () => renderGalleryPage(page));
        return button;
    };

    galleryPagination.appendChild(createButton('Previous', currentGalleryPage - 1, currentGalleryPage === 1));

    const pageInfo = document.createElement('span');
    pageInfo.textContent = ` Page ${currentGalleryPage} of ${totalPages} `;
    pageInfo.style.margin = '0 10px';
    pageInfo.style.verticalAlign = 'middle';
    galleryPagination.appendChild(pageInfo);

    galleryPagination.appendChild(createButton('Next', currentGalleryPage + 1, currentGalleryPage === totalPages));
}

// --- Database Subscription ---
function handleSongUpdates(songs) {
    console.log("Received updated song list from database:", songs.length);
    // Ensure sorting is correct (newest first)
    allSongs = songs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    // Re-render the current page ONLY if the gallery tab is active or becomes active
    const galleryTab = document.getElementById('gallery-tab');
     if (galleryTab && galleryTab.classList.contains('active')) {
         renderGalleryPage(currentGalleryPage);
     } else {
         // If not active, just update the data. Pagination controls will be
         // rendered correctly when the tab is switched to. We might need to reset
         // currentGalleryPage if the total number of pages decreases below it.
         const totalPages = Math.ceil(allSongs.length / GALLERY_ITEMS_PER_PAGE);
         if (currentGalleryPage > totalPages && totalPages > 0) {
             currentGalleryPage = totalPages;
         } else if (totalPages === 0) {
             currentGalleryPage = 1;
         }
         // No immediate re-render needed, but data is fresh.
     }
}

// Subscribe to song updates
room.collection(SONG_COLLECTION_TYPE).subscribe(handleSongUpdates);

// --- Initial Setup ---
function initializeApp() {
    // Activate the first tab by default
    if (tabButtons.length > 0 && tabContents.length > 0) {
        tabButtons.forEach((btn, index) => btn.classList.toggle('active', index === 0));
        tabContents.forEach((content, index) => content.classList.toggle('active', index === 0));
    } else {
        console.warn("No tabs found to initialize.");
    }

    // Initialize WebSocket connection on load
    setupWebSocket();

    // Clean up old tasks from activeTasks occasionally
    cleanupStaleTasks();
    setInterval(cleanupStaleTasks, 30 * 60 * 1000); // Run every 30 mins

    // Initial render of gallery (might be empty)
     renderGalleryPage(1);

    // Add listener to re-render gallery if tab becomes active
    document.querySelector('.tabs').addEventListener('click', (e) => {
        if (e.target.classList.contains('tab-button') && e.target.dataset.target === 'gallery-tab') {
            // Gallery tab was clicked, ensure it's rendered with latest data
            renderGalleryPage(currentGalleryPage);
        }
    });
}

// --- Stale Task Cleanup ---
function cleanupStaleTasks() {
    const now = Date.now();
    let cleanedCount = 0;
    /* @tweakable Time in ms after which a temporary task entry (before getting task ID) is considered stale */
    const tempThreshold = 5 * 60 * 1000; // 5 minutes

    for (const key in activeTasks) {
        // Check temporary keys (start with 'temp_')
        if (key.startsWith('temp_')) {
             if (activeTasks[key]?.timestamp && (now - activeTasks[key].timestamp > tempThreshold)) {
                  console.log(`Removing stale temporary task entry ${key} (older than ${tempThreshold / (60 * 1000)} mins).`);
                  delete activeTasks[key];
                  cleanedCount++;
             }
        // Check actual task keys (not starting with 'temp_')
        } else if (activeTasks[key]?.timestamp && (now - activeTasks[key].timestamp > STALE_TASK_CLEANUP_THRESHOLD)) {
            console.log(`Removing stale task ${key} from activeTasks (older than ${STALE_TASK_CLEANUP_THRESHOLD / (60 * 1000)} mins).`);
            delete activeTasks[key];
            cleanedCount++;
        }
    }
     if (cleanedCount > 0) {
         console.log(`Cleaned up ${cleanedCount} stale task entries.`);
     }
}

// Run initial setup when the script loads
initializeApp();