import { API_BASE_URL, DEFAULT_PROMPT_STRENGTH, WEBSOCKET_URL, STATUS_POLL_INTERVAL, DEFAULT_NUM_SONGS, DEFAULT_OUTPUT_FORMAT, SONG_COLLECTION_TYPE, GALLERY_ITEMS_PER_PAGE } from './config.js';
import { io } from "socket.io-client";
// Use named import for JSZip as it doesn't have a default export
import * as JSZip from 'jszip';
// Use namespace import for file-saver as it might not export 'saveAs' directly in all module contexts
import * as FileSaver from 'file-saver';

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
const generateResponseDiv = document.getElementById('generate-response');
const generateResponseOutput = generateResponseDiv.querySelector('.latest-status-json');
const generateStatusHistory = generateResponseDiv.querySelector('.status-updates-history');
const generateSongLinks = generateResponseDiv.querySelector('.song-links-output');
const generateStatusHeading = generateResponseDiv.querySelector('.status-history-heading');

const extendForm = document.getElementById('extend-form');
const extendAudioSourceSelect = document.getElementById('extend-audio-source');
const extendAudioUrlGroup = document.getElementById('extend-audio-url-group');
const extendAudioUploadGroup = document.getElementById('extend-audio-upload-group');
const extendResponseDiv = document.getElementById('extend-response');
const extendResponseOutput = extendResponseDiv.querySelector('.latest-status-json');
const extendStatusHistory = extendResponseDiv.querySelector('.status-updates-history');
const extendSongLinks = extendResponseDiv.querySelector('.song-links-output');
const extendStatusHeading = extendResponseDiv.querySelector('.status-history-heading');

const inpaintForm = document.getElementById('inpaint-form');
const inpaintAudioSourceSelect = document.getElementById('inpaint-audio-source');
const inpaintAudioUrlGroup = document.getElementById('inpaint-audio-url-group');
const inpaintAudioUploadGroup = document.getElementById('inpaint-audio-upload-group');
const inpaintResponseDiv = document.getElementById('inpaint-response');
const inpaintResponseOutput = inpaintResponseDiv.querySelector('.latest-status-json');
const inpaintStatusHistory = inpaintResponseDiv.querySelector('.status-updates-history');
const inpaintSongLinks = inpaintResponseDiv.querySelector('.song-links-output');
const inpaintStatusHeading = inpaintResponseDiv.querySelector('.status-history-heading');

const statusForm = document.getElementById('status-form');
const statusResponseDiv = document.getElementById('status-response');
const statusResponseOutput = statusResponseDiv.querySelector('.latest-status-json');
const statusUpdatesDiv = statusResponseDiv.querySelector('.status-updates-history'); // Renamed ID in HTML? No, keep for manual checks
const songLinksDiv = statusResponseDiv.querySelector('.song-links-output'); // Renamed ID in HTML? No, keep for manual checks
const statusTaskIdInput = document.getElementById('status-task-id'); // Get the input field
const statusStatusHeading = statusResponseDiv.querySelector('.status-history-heading');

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

function displayError(outputElement, errorData) {
    console.error("API/Socket Error:", errorData);
    const message = errorData.message || errorData.error || 'An unknown error occurred.';
    const detail = errorData.detail ? `\nDetail: ${JSON.stringify(errorData.detail)}` : '';
    if (outputElement) {
        outputElement.textContent = `Error: ${message}${detail}`;
    } else {
        console.warn("Attempted to display error in a non-existent element. Error:", message, detail);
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

// --- Active Task Management ---
// Store mapping from task ID to original payload and relevant UI elements for updates
let activeTasks = {};
/* Example structure:
activeTasks[taskId] = {
    payload: originalPayload,
    timestamp: Date.now(),
    responseElement: generateResponseOutput, // pre>code element for latest JSON
    statusHistoryElement: generateStatusHistory, // div for status paragraphs
    songLinksElement: generateSongLinks, // div for download links
    statusHeadingElement: generateStatusHeading // h4 heading for history
};
*/

// --- WebSocket Setup and Event Handling ---
function setupWebSocket() {
    // ... (disconnect previous, connection attempt - same as before) ...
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
        // Maybe update UI or attempt reconnection
    });

    socket.on('connect_error', (error) => {
        console.error('WebSocket connection error:', error);
        // Display error in a prominent place, e.g., the generate tab initially
        displayError(generateResponseOutput, { message: `WebSocket connection failed: ${error.message}. Ensure the backend proxy is running and accessible at ${WEBSOCKET_URL}. Check browser console for details.`});
    });

    // --- Task Submission Response Handling ---
    socket.on('task_response', (data) => {
        console.log('Received task_response:', data);

        // Find the temporary entry using the original form's response div ID
        let tempKey;
        let taskDetails;
        switch (data.requestType) {
            case 'generate': tempKey = 'generate-response'; break;
            case 'extend': tempKey = 'extend-response'; break;
            case 'inpaint': tempKey = 'inpaint-response'; break;
            default: console.warn("Unknown task type in response:", data.requestType); return;
        }

        taskDetails = activeTasks[tempKey]; // Retrieve temporary data

        if (!taskDetails) {
            console.warn(`Could not find temporary task details for ${tempKey}`);
            // Display the initial response somewhere as fallback (e.g., generate tab)
            displayResponse(generateResponseOutput, data.response);
            return;
        }

        // Display initial response in the correct tab's pre > code element
        displayResponse(taskDetails.responseElement, data.response);

        // If a task_id is returned, move details to be keyed by task_id and start status check
        if (data.response && data.response.task_id) {
            const taskId = data.response.task_id;
            // Transfer data from tempKey to taskId key
            activeTasks[taskId] = { ...taskDetails, timestamp: Date.now() };
            delete activeTasks[tempKey]; // Clean up temporary entry
            console.log(`Associated payload and UI elements with taskId ${taskId}`, activeTasks[taskId]);

            // Clear previous status history/links for this specific task area
            if (activeTasks[taskId].statusHistoryElement) activeTasks[taskId].statusHistoryElement.innerHTML = '';
            if (activeTasks[taskId].songLinksElement) activeTasks[taskId].songLinksElement.innerHTML = '';
            if (activeTasks[taskId].statusHeadingElement) activeTasks[taskId].statusHeadingElement.style.display = 'none'; // Hide heading initially


            // Automatically request status updates for this new task
            requestStatusUpdates(taskId);

             // Optionally update the manual status check input
            statusTaskIdInput.value = taskId;

        } else {
            // Handle case where task submission failed immediately (no task_id)
            console.warn(`Task submission for ${data.requestType} did not return a task_id.`);
            displayError(taskDetails.responseElement, data.response || { message: "Task submission did not return a task ID." });
            delete activeTasks[tempKey]; // Clean up temp entry
        }
    });

    // --- Status Update Handling ---
    socket.on('status_update', (data) => {
        console.log('Received status_update:', data);
        const taskId = data.taskId;
        const taskDetails = activeTasks[taskId];

        // Find the correct UI elements based on the task ID
        let targetResponseEl, targetHistoryEl, targetLinksEl, targetHeadingEl;

        if (taskDetails) {
            // Task was initiated in this session, update its specific tab
            targetResponseEl = taskDetails.responseElement;
            targetHistoryEl = taskDetails.statusHistoryElement;
            targetLinksEl = taskDetails.songLinksElement;
            targetHeadingEl = taskDetails.statusHeadingElement;
        } else if (taskId === statusTaskIdInput.value) {
            // Task ID matches the one manually entered in the "Check Status" tab
            console.log(`Status update for manually tracked task ${taskId}.`);
            targetResponseEl = statusResponseOutput;
            targetHistoryEl = statusUpdatesDiv; // Use the elements from the status tab
            targetLinksEl = songLinksDiv;
            targetHeadingEl = statusStatusHeading;
        } else {
            // Status update for a task not actively tracked in UI (ignore or log)
            console.log(`Status update for untracked task ${taskId} ignored.`);
            return;
        }

        // Update the UI elements if they exist
        if (targetResponseEl) displayResponse(targetResponseEl, data.statusData);
        if (targetHistoryEl && targetLinksEl && targetHeadingEl) {
             if (targetHeadingEl.style.display === 'none') {
                targetHeadingEl.style.display = 'block'; // Show heading once history starts
            }
            updateStatusDisplay(data.statusData, targetHistoryEl, targetLinksEl); // Update history/links
        } else {
            console.warn(`Missing UI elements for task ${taskId}. Cannot display full status.`);
            // Fallback: display latest status in the dedicated status tab if taskId matches
             if (taskId === statusTaskIdInput.value && statusResponseOutput) {
                 displayResponse(statusResponseOutput, data.statusData);
             }
        }


        // Check if task succeeded and save to database
        if (data.statusData && data.statusData.status === 'SUCCESS') {
            if (taskDetails) { // Only save if we have the original payload
                console.log(`Task ${taskId} succeeded. Saving to database with details:`, data.statusData, taskDetails.payload);
                saveSongToDatabase(data.statusData, taskDetails.payload);
                // Optionally remove from activeTasks after success? Or keep for history viewing?
                // Let's keep it for now, cleanupStaleTasks will handle later.
            } else {
                 console.warn(`Task ${taskId} succeeded but no original payload found (likely manually tracked). Cannot save full details to DB.`);
                 // Optionally save with partial info if desired
                 saveSongToDatabase(data.statusData, null); // Save partial info
            }
        } else if (data.statusData && data.statusData.status === 'FAILURE') {
            // Maybe add extra styling for failure in the history? (Already done via CSS)
             console.log(`Task ${taskId} failed. Marked as inactive.`);
             // Keep in activeTasks for history, cleanupStaleTasks will remove eventually.
        }
    });

    // --- API Error Handling ---
    socket.on('api_error', (errorData) => {
        console.error('Received API Error:', errorData);
        let outputElement;
        let taskDetails = errorData.taskId ? activeTasks[errorData.taskId] : null;

        if (taskDetails && taskDetails.responseElement) {
            // Error related to a known task, display in its tab
            outputElement = taskDetails.responseElement;
        } else if (errorData.context === 'status_polling' && errorData.taskId === statusTaskIdInput.value) {
             // Status polling error for manually tracked task
             outputElement = statusResponseOutput;
             if (statusUpdatesDiv) statusUpdatesDiv.innerHTML += `<p style="color: red;">Error fetching status updates for ${errorData.taskId}.</p>`;
        } else {
            // Determine fallback output element based on request type if possible
            switch (errorData.requestType) {
                case 'generate': outputElement = generateResponseOutput; break;
                case 'extend': outputElement = extendResponseOutput; break;
                case 'inpaint': outputElement = inpaintResponseOutput; break;
                case 'status': outputElement = statusResponseOutput; break;
                default:
                    console.warn("API error for unknown request type/context:", errorData.requestType, "Displaying in generate tab.");
                    outputElement = generateResponseOutput; // Default display area
            }
        }

        displayError(outputElement, errorData);

        // If the error relates to a specific task, maybe update its history display
        if (taskDetails && taskDetails.statusHistoryElement) {
             const p = document.createElement('p');
             p.style.color = 'red';
             p.style.fontWeight = 'bold';
             p.textContent = `API Error: ${errorData.message || 'Unknown error'}`;
             taskDetails.statusHistoryElement.appendChild(p);
        }
    });
}

// --- Function to Send Task Submission via WebSocket ---
function submitTask(type, payload, responseDivId) { // Pass the ID of the response div
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key.");
        return;
    }
    if (!socket || !socket.connected) {
        alert("WebSocket is not connected. Please ensure the backend is running and refresh the page.");
        return;
    }

    // Find the UI elements within the specified response div
    const responseDiv = document.getElementById(responseDivId);
    if (!responseDiv) {
        console.error(`Could not find response div with ID: ${responseDivId}`);
        alert("Internal error: Could not find UI elements for response.");
        return;
    }
    const responseElement = responseDiv.querySelector('.latest-status-json');
    const statusHistoryElement = responseDiv.querySelector('.status-updates-history');
    const songLinksElement = responseDiv.querySelector('.song-links-output');
    const statusHeadingElement = responseDiv.querySelector('.status-history-heading');

    if (!responseElement || !statusHistoryElement || !songLinksElement || !statusHeadingElement) {
        console.error(`Missing required child elements within #${responseDivId}`);
        alert("Internal error: Missing UI elements for status display.");
        return;
    }

    // Clear previous output and show sending message
    responseElement.textContent = 'Sending request via WebSocket...';
    statusHistoryElement.innerHTML = '';
    songLinksElement.innerHTML = '';
    statusHeadingElement.style.display = 'none';

    console.log(`Emitting '${type}_task':`, { apiKey: "key_hidden", payload }); // Avoid logging key

    // Store the payload and UI elements temporarily, keyed by the response div's ID
    // This will be associated with the task_id when the response comes back
    activeTasks[responseDivId] = {
        payload: payload,
        responseElement: responseElement,
        statusHistoryElement: statusHistoryElement,
        songLinksElement: songLinksElement,
        statusHeadingElement: statusHeadingElement
        // timestamp will be added when task_id is received
    };

    socket.emit('submit_task', {
        type: type,
        apiKey: apiKey,
        payload: payload
    });
}

// --- Function to Request Status Updates ---
function requestStatusUpdates(taskId) {
    const apiKey = getApiKey();
    if (!apiKey) {
        // Don't alert here, as it might be called automatically
        console.warn("Cannot request status updates without API Key.");
        return;
    }
    if (!taskId) {
        console.warn("Cannot request status updates without Task ID.");
        return;
    }
    if (!socket || !socket.connected) {
        console.warn("WebSocket is not connected. Cannot request status updates.");
        return;
    }

    // No need to clear UI here - the status_update handler manages UI for the specific task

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

    // Use provided payload or create a default if manually tracked
    const payload = originalPayload || {};

    for (const url of songUrls) {
        const recordData = {
            taskId: taskId,
            songUrl: url,
            prompt: payload.prompt || statusData.prompt || null, // Fallback to status data prompt if available
            tags: payload.tags || statusData.tags || [], // Fallback
            lyrics: payload.lyrics || statusData.lyrics || null, // Fallback
            instrumental: typeof payload.instrumental === 'boolean' ? payload.instrumental : (statusData.instrumental || false), // Fallback
            seed: payload.seed || statusData.seed || null, // Fallback
            // Include generation type if available in payload
            generationType: payload.type || 'unknown', // e.g., 'generate', 'extend', 'inpaint'
            // Add other relevant fields from originalPayload if needed
            // username and created_at are added automatically by WebsimSocket
        };

        try {
            const createdRecord = await room.collection(SONG_COLLECTION_TYPE).create(recordData);
            console.log("Song record created successfully:", createdRecord);
        } catch (error) {
            console.error("Error creating song record in database:", error, "Data:", recordData);
            // Optionally notify the user or log to a specific error area
        }
    }
}

// --- Event Listeners ---

// Tab Switching
tabButtons.forEach(button => {
    button.addEventListener('click', () => {
        const targetId = button.dataset.target;

        // Deactivate all buttons and content
        tabButtons.forEach(btn => btn.classList.remove('active'));
        tabContents.forEach(content => content.classList.remove('active'));

        // Activate the clicked button and corresponding content
        button.classList.add('active');
        document.getElementById(targetId).classList.add('active');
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
                bitRateSelect.value = ''; // Reset bit rate if disabled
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
            if (sourceSelect.value === 'url') {
                urlGroup.style.display = 'block';
                uploadGroup.style.display = 'none';
            } else {
                urlGroup.style.display = 'none';
                uploadGroup.style.display = 'block';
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
        type: 'generate', // Add type for saving later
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
    Object.keys(payload).forEach(key => (payload[key] === null) && delete payload[key]); // Clean nulls
    if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
        alert("Please provide at least one of: Tags, Lyrics, or Prompt."); return;
    }
    submitTask('generate', payload, 'generate-response');
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const audioSource = document.getElementById('extend-audio-source').value;
    const audioUrlInput = document.getElementById('extend-audio-url');
    const audioFileInput = document.getElementById('extend-audio-file');
    let audioData = {};
    try {
        if (audioSource === 'url') {
            if (!audioUrlInput.value) { alert("Please provide an Audio URL."); return; }
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files || audioFileInput.files.length === 0) { alert("Please select an audio file to upload."); return; }
            extendResponseOutput.textContent = 'Reading audio file...'; // Use correct output element
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
             extendResponseOutput.textContent = 'Audio file read. Sending request...';
        }
    } catch (error) { displayError(extendResponseOutput, { message: `Error reading file: ${error.message}` }); return; }

    const payload = {
        type: 'extend', // Add type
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
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) || 0.0 // Default if null
    };
    if (payload.extend_duration === null) { alert("Please specify the Extend Duration."); return; }
    if (payload.extend_duration < 0 || payload.extend_duration > 85.0) { alert("Extend Duration must be between 0 and 85.0 seconds."); return; }
    Object.keys(payload).forEach(key => (payload[key] === null) && delete payload[key]); // Clean nulls
     if (!payload.instrumental && !payload.tags?.length && !payload.lyrics && !payload.prompt) { alert("Please provide Tags, Lyrics, or Prompt for non-instrumental extension."); return; }

    submitTask('extend', payload, 'extend-response');
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const audioSource = document.getElementById('inpaint-audio-source').value;
    const audioUrlInput = document.getElementById('inpaint-audio-url');
    const audioFileInput = document.getElementById('inpaint-audio-file');
    let audioData = {};
    try {
        if (audioSource === 'url') {
            if (!audioUrlInput.value) { alert("Please provide an Audio URL."); return; }
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files || audioFileInput.files.length === 0) { alert("Please select an audio file to upload."); return; }
             inpaintResponseOutput.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
             inpaintResponseOutput.textContent = 'Audio file read. Sending request...';
        }
    } catch (error) { displayError(inpaintResponseOutput, { message: `Error reading file: ${error.message}` }); return; }

    const start = parseFloat(document.getElementById('inpaint-sections-start').value);
    const end = parseFloat(document.getElementById('inpaint-sections-end').value);
    const lyrics = document.getElementById('inpaint-lyrics').value;
    if (isNaN(start) || isNaN(end) || start < 0 || end <= start) { alert("Please enter valid start and end times (end > start)."); return; }
    if (!lyrics) { alert("Lyrics are required for inpainting."); return; }

    const payload = {
        type: 'inpaint', // Add type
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
    Object.keys(payload).forEach(key => (payload[key] === null) && delete payload[key]); // Clean nulls

    submitTask('inpaint', payload, 'inpaint-response');
});

// --- Status Checking Form (Manual) ---
statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value.trim();
    if (!taskId) {
        alert("Please enter a Task ID.");
        return;
    }
     // Clear previous manual check results
    statusResponseOutput.textContent = '{}';
    statusUpdatesDiv.innerHTML = '';
    songLinksDiv.innerHTML = '';
    statusStatusHeading.style.display = 'none';

    // Check if we already have this task active from another tab
    if (activeTasks[taskId]) {
        alert(`Task ${taskId} was initiated in another tab. Status updates should appear there automatically.`);
        // Optional: Switch to the tab where the task is active? (More complex UI logic)
        return;
    }

    console.log(`Manually requesting status updates for task: ${taskId}`);
    requestStatusUpdates(taskId); // Tell backend to start polling and sending updates for this ID
});

// --- Status Display Update Function ---
// This function now updates specific containers passed to it
function updateStatusDisplay(data, historyContainer, linksContainer) {
    if (!historyContainer || !linksContainer) {
        console.warn("Missing container elements for status display update.");
        return;
    }

    // Clear previous links before adding new ones (if any)
    linksContainer.innerHTML = '';

    const statusHistory = data.status_history || [{ status: data.status, timestamp: new Date().toISOString() }];

    // --- Option 1: Replace entire history (simpler) ---
    // historyContainer.innerHTML = ''; // Clear previous history
    // statusHistory.slice().reverse().forEach(update => { // Show latest first
    //     const p = document.createElement('p');
    //     p.classList.add(`status-${update.status.replace(/ /g, '_')}`);
    //     const timestamp = new Date(update.timestamp).toLocaleString();
    //     p.textContent = `${timestamp}: ${update.status}`;
    //     historyContainer.appendChild(p);
    // });

    // --- Option 2: Append only new statuses (more complex, preserves order better) ---
    const existingStatuses = new Set(Array.from(historyContainer.children).map(p => p.textContent.split(': ')[1]));
    statusHistory.forEach(update => {
        const statusText = `${new Date(update.timestamp).toLocaleString()}: ${update.status}`;
        if (!existingStatuses.has(update.status)) { // Avoid duplicates if backend sends full history repeatedly
            const p = document.createElement('p');
            p.classList.add(`status-${update.status.replace(/ /g, '_')}`);
            p.textContent = statusText;
             // Insert in chronological order (newest at the bottom)
             // Find the correct insertion point based on timestamp (or just append)
             // For simplicity, let's just append here. If order matters strictly, more logic needed.
             historyContainer.appendChild(p); // Append new status updates
             existingStatuses.add(update.status); // Add to set to prevent duplicates in this update cycle
        }
    });

    // Display song links if successful
    if (data.status === 'SUCCESS' && data.song_paths && data.song_paths.length > 0) {
        data.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download Song ${index + 1}`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            linksContainer.appendChild(a);
        });
    } else if (data.status === 'FAILURE') {
        // Add failure message to history if not already there from status loop
        const failureMessage = `Task Failed. Reason: ${data.error_message || 'Unknown error'}`;
        if (!existingStatuses.has('FAILURE')) {
             const p = document.createElement('p');
             p.classList.add('status-FAILURE');
             p.textContent = `${new Date().toLocaleString()}: ${failureMessage}`;
             historyContainer.appendChild(p);
        }
    }
}

// --- Download Backend ---
// (JSZip/FileSaver logic remains largely the same, ensure imports are correct)
downloadBackendButton.addEventListener('click', async () => {
    try {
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
# Read poll interval from environment or use default from config.js
STATUS_POLL_INTERVAL_SECONDS = int(os.environ.get('STATUS_POLL_INTERVAL', 5000)) / 1000.0
# @tweakable Max consecutive errors before stopping status poll for a task in backend
MAX_POLLING_ERRORS = 3

# Store active status polling threads: {client_sid: {task_id: thread_object}}
active_status_polls = {}
poll_lock = threading.Lock() # To safely modify the active_status_polls dict

# --- Helper Function for Sonauto API Calls ---
def call_sonauto_api(endpoint, method='POST', api_key=None, payload=None, task_id=None):
    """Makes a call to the Sonauto API."""
    if not api_key:
        return {"error": "API key missing"}, 401

    headers = {"Authorization": api_key}
    url = f"{SONAUTO_API_BASE}{endpoint}"
    if task_id:
        url = f"{SONAUTO_API_BASE}/generations/{task_id}" # Status check URL

    try:
        logging.info(f"Calling Sonauto API: {method} {url}")
        if method == 'POST':
            headers["Content-Type"] = "application/json"
            # logging.debug(f"Payload keys: {list(payload.keys())}") # Log keys, not full payload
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
                error_detail = e.response.json().get('detail', error_detail)
            except ValueError:
                error_detail = e.response.text
            # Try to parse FastAPI validation errors specifically
            if isinstance(error_detail, list):
                try:
                    error_detail = "; ".join([f"{d.get('loc', ['unknown'])[1]}: {d.get('msg', 'Validation error')}" for d in error_detail])
                except Exception:
                    error_detail = str(error_detail) # Fallback
        return {"error": "Sonauto API error", "detail": error_detail}, status_code

    except Exception as e:
        logging.exception(f"Unexpected error during Sonauto API call ({url}).")
        return {"error": "Internal server error"}, 500

# --- Status Polling Background Task ---
def poll_status_task(sid, api_key, task_id):
    """Polls Sonauto status for a task_id and emits updates to the client."""
    logging.info(f"[SID: {sid}] Starting status polling for task: {task_id}")
    last_status = None
    consecutive_errors = 0
    # Use MAX_POLLING_ERRORS defined above

    while True:
        # Check if this task should still be polled for this client
        with poll_lock:
            if sid not in active_status_polls or task_id not in active_status_polls[sid]:
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (client disconnected or requested stop).")
                break # Exit the loop if polling was cancelled

            # Check if the thread object itself is marked for stop (another way to signal stop)
            current_thread = threading.current_thread()
            if getattr(current_thread, "should_stop", False):
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (thread marked to stop).")
                break

        status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)

        if status_code >= 400:
            logging.error(f"[SID: {sid}] Error fetching status for task {task_id}: {status_code} - {status_data.get('detail', status_data.get('error', 'Unknown error'))}")
            consecutive_errors += 1
            # Emit error to client
            socketio.emit('api_error', {
                'message': f"Failed to fetch status for task {task_id}",
                'detail': status_data,
                'requestType': 'status',
                'context': 'status_polling',
                'taskId': task_id
            }, to=sid)
            if consecutive_errors >= MAX_POLLING_ERRORS:
                logging.warning(f"[SID: {sid}] Stopping polling for task {task_id} due to {MAX_POLLING_ERRORS} consecutive errors.")
                break # Stop polling after too many errors
            time.sleep(STATUS_POLL_INTERVAL_SECONDS * 2) # Wait longer after error
            continue # Try again after delay

        # Reset error count on success
        consecutive_errors = 0

        current_status = status_data.get('status')
        logging.info(f"[SID: {sid}] Status for task {task_id}: {current_status}")

        # Emit update to the client
        socketio.emit('status_update', {
            'taskId': task_id,
            'statusData': status_data # Send full data including history if available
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
        if sid in active_status_polls and task_id in active_status_polls[sid]:
            thread_to_stop = active_status_polls[sid].pop(task_id, None)
            if not active_status_polls[sid]: # Remove SID entry if no more tasks
                del active_status_polls[sid]
            logging.info(f"[SID: {sid}] Removed task {task_id} from active polls.")
            # Optionally signal the thread to stop if needed (though it should exit naturally)
            if thread_to_stop:
                setattr(thread_to_stop, "should_stop", True)


def stop_all_polling_for_client(sid):
    """Stop all polling threads for a disconnecting client."""
    with poll_lock:
        if sid in active_status_polls:
            task_ids = list(active_status_polls[sid].keys())
            logging.info(f"[SID: {sid}] Stopping all ({len(task_ids)}) polling threads for disconnecting client.")
            for task_id in task_ids:
                thread_to_stop = active_status_polls[sid].pop(task_id, None)
                if thread_to_stop:
                    setattr(thread_to_stop, "should_stop", True) # Signal thread to stop
            del active_status_polls[sid] # Remove client entry


# --- SocketIO Event Handlers ---

@socketio.on('connect')
def handle_connect():
    sid = flask_request.sid
    logging.info(f"Client connected: {sid}")
    emit('message', {'data': 'Connected to backend proxy!', 'sid': sid}) # Send confirmation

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
    logging.info(f"[SID: {sid}] Received 'submit_task' event. Type: {data.get('type')}")

    api_key = data.get('apiKey')
    payload = data.get('payload')
    task_type = data.get('type') # 'generate', 'extend', 'inpaint'

    if not api_key or not payload or not task_type:
        logging.warning(f"[SID: {sid}] Invalid 'submit_task' data received.")
        emit('api_error', {'message': 'Invalid request data.', 'requestType': task_type}, to=sid)
        return

    # Determine Sonauto endpoint
    endpoint_map = {
        'generate': '/generations',
        'extend': '/generations/extend',
        'inpaint': '/generations/inpaint'
    }
    endpoint = endpoint_map.get(task_type)

    if not endpoint:
        logging.warning(f"[SID: {sid}] Unknown task type: {task_type}")
        emit('api_error', {'message': f"Unknown task type: {task_type}", 'requestType': task_type}, to=sid)
        return

    # Add Bearer prefix if missing
    if not api_key.startswith('Bearer '):
        api_key = f'Bearer {api_key}'

    // Remove our internal 'type' field before sending to Sonauto
    payload_to_send = payload.copy()
    payload_to_send.pop('type', None)

    response_data, status_code = call_sonauto_api(endpoint, method='POST', api_key=api_key, payload=payload_to_send)

    // Send response back to the specific client
    if status_code < 400:
        logging.info(f"[SID: {sid}] Task submission successful for type {task_type}. Task ID: {response_data.get('task_id')}")
        emit('task_response', {
            'requestType': task_type,
            'response': response_data
        }, to=sid)
        // Automatically start status polling if task_id received
        if (response_data.get('task_id')):
            // Pass SID override because flask_request context isn't available here
            handle_get_status({'apiKey': api_key, 'taskId': response_data['task_id']}, sid_override=sid)
    else:
        logging.error(f"[SID: {sid}] Task submission failed for type {task_type}. Status: {status_code}, Response: {response_data}")
        emit('api_error', {
            'message': f"API call failed for {task_type}",
            'detail': response_data,
            'statusCode': status_code,
            'requestType': task_type
        }, to=sid)


@socketio.on('get_status')
def handle_get_status(data, sid_override=None):
    """Handles status check requests and starts polling."""
    sid = sid_override or flask_request.sid # Use override if called internally
    task_id = data.get('taskId')
    api_key = data.get('apiKey')

    logging.info(f"[SID: {sid}] Received 'get_status' request for task: {task_id}")

    if not api_key or not task_id:
        logging.warning(f"[SID: {sid}] Invalid 'get_status' data received.")
        emit('api_error', {'message': 'Invalid status request data (missing key or task ID).', 'requestType': 'status'}, to=sid)
        return

    // Add Bearer prefix if missing
    if not api_key.startswith('Bearer '):
        api_key = f'Bearer {api_key}'

    // Stop any previous polling for the same task *for this client*
    // We might want this if user manually re-requests status for an active task
    // stop_polling_for_task(sid, task_id) # Decided against auto-stopping here

    // Check if polling is already active for this task/client
    with poll_lock:
        if (sid in active_status_polls and task_id in active_status_polls.get(sid, {})):
            logging.info(f"[SID: {sid}] Polling already active for task {task_id}. Triggering immediate status send.")
            // Fetch current status once immediately and send it back,
            // as the frontend might have cleared its display expecting a fresh update.
            // Do this outside the lock to avoid holding it during API call.

            def fetch_and_send_initial_status():
                 status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)
                 if (status_code < 400):
                      socketio.emit('status_update', {
                          'taskId': task_id,
                          'statusData': status_data
                      }, to=sid)
                 else:
                      socketio.emit('api_error', {
                            'message': f"Failed initial status fetch for {task_id}",
                            'detail': status_data,
                            'requestType': 'status',
                            'context': 'initial_status_fetch',
                            'taskId': task_id
                      }, to=sid)

            // Run in a separate thread to avoid blocking the event handler
            initial_fetch_thread = threading.Thread(target=fetch_and_send_initial_status)
            initial_fetch_thread.start()

            return # Don't start another polling thread

    // Start a new polling thread
    logging.info(f"[SID: {sid}] Initiating new polling thread for task: {task_id}")
    poll_thread = threading.Thread(target=poll_status_task, args=(sid, api_key, task_id), daemon=True)

    // Store the thread object
    with poll_lock:
        if not (sid in active_status_polls):
            active_status_polls[sid] = {}
        active_status_polls[sid][task_id] = poll_thread

    poll_thread.start()
    logging.info(f"[SID: {sid}] Polling thread started for task: {task_id}")
    // Initial status is fetched by the thread itself


// --- Simple HTTP Route for Health Check / Info ---
@app.route('/')
def index():
    active_polls_count = 0
    with poll_lock: # Access shared dict safely
        active_polls_count = sum(len(tasks) for tasks in active_status_polls.values())
    return jsonify({
        "message": "Sonauto Backend Proxy Running (WebSocket Ready)",
        "status_polling_interval_seconds": STATUS_POLL_INTERVAL_SECONDS,
        "active_clients_with_polls": len(active_status_polls),
        "active_polls_total": active_polls_count
    })

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    logging.info(f"Starting Flask-SocketIO server on host 0.0.0.0, port {port}")
    // Use socketio.run to handle both HTTP and WebSocket traffic
    socketio.run(app, host='0.0.0.0', port=port, debug=False, use_reloader=False, allow_unsafe_werkzeug=True)

`;
        zip.file("app.py", appPyContent);

        // Add requirements.txt - UPDATED
        const requirementsContent = `
Flask>=2.0
requests>=2.25
Flask-Cors>=3.0
Flask-SocketIO>=5.0 # Added WebSocket library
python-engineio>=4.0 # Required by Flask-SocketIO
python-socketio>=5.0 # Required by Flask-SocketIO
Werkzeug>=2.0 # Often needed with specific Flask/SocketIO versions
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
*   Receives Task IDs from Sonauto and automatically starts polling the Sonauto status endpoint in the background.
*   Pushes status updates back to the specific frontend client via WebSockets in real-time.
*   Handles Base64 audio uploads for Extend/Inpaint via WebSocket messages.
*   Includes a simple HTTP endpoint \`/\` for health checks.
*   Provides a downloadable .zip package for easy setup.
*   Configurable polling interval and error thresholds.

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

You can optionally set the \`STATUS_POLL_INTERVAL\` environment variable (in milliseconds) to change the backend polling frequency (default is 5000).

## Frontend Configuration

1.  Make sure the frontend code (HTML/CSS/JS) is served (e.g., using a simple HTTP server, or just opening \`index.html\` might work depending on browser security settings).
2.  In the \`config.js\` file of the frontend, ensure the \`WEBSOCKET_URL\` points to your running backend server (including the correct protocol \`ws://\` or \`wss://\` if using SSL). The default is usually \`ws://127.0.0.1:5000\`.
    \`\`\`javascript
    /* @tweakable WebSocket URL for real-time communication */
    export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Or your server's address
    \`\`\`
3.  The \`API_BASE_URL\` in \`config.js\` is now less critical for API calls but might still be used for things like the initial download button or if you add other standard HTTP endpoints later.
4.  Open the frontend \`index.html\` in your browser. Enter your Sonauto API key in the Authentication section.
5.  Use the forms to make requests. The requests will be sent via WebSocket to your local Python server, which will then call the Sonauto API using your key and push status updates back.

## Security Note

This proxy server expects the Sonauto API key to be sent with each WebSocket message. While convenient for this example, be aware that the key is still handled by the client-side JavaScript. For higher security applications, consider implementing server-side API key management where the key never leaves the backend.
`;
        zip.file("README.md", readmeContent);

        downloadBackendButton.textContent = "Generating Zip...";
        downloadBackendButton.disabled = true;
        const content = await zip.generateAsync({ type: "blob" });
        // Use FileSaver via namespace import
        FileSaver.saveAs(content, "sonauto_backend_proxy_websocket.zip");
    } catch (error) {
        console.error("Error generating zip file:", error);
        alert("Failed to generate backend zip file.");
        // Display error more visibly?
        if (generateResponseOutput) displayError(generateResponseOutput, { message: "Failed to generate backend ZIP." });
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
        galleryContent.innerHTML = '<p>No songs generated yet. Use the Generate, Extend, or Inpaint tabs!</p>';
    } else if (songsToDisplay.length === 0 && pageNumber > 1) {
        galleryContent.innerHTML = '<p>No more songs to display.</p>';
    } else {
        songsToDisplay.forEach(song => {
            const item = document.createElement('div');
            item.className = 'song-item';

            const escapeHTML = (str) => str ? String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;') : '';

            const promptText = escapeHTML(song.prompt);
            const tagsText = Array.isArray(song.tags) ? escapeHTML(song.tags.join(', ')) : '';
            const lyricsSnippet = escapeHTML(song.lyrics ? song.lyrics.substring(0, 100) + (song.lyrics.length > 100 ? '...' : '') : '');
            const generationType = escapeHTML(song.generationType);

            item.innerHTML = `
                <div class="song-creator">
                    <img src="https://images.websim.ai/avatar/${song.username}" alt="${song.username}'s avatar" loading="lazy">
                    <span>${escapeHTML(song.username)}</span>
                    <span class="song-timestamp">${new Date(song.created_at).toLocaleString()}</span>
                 </div>
                <div class="song-details">
                    ${generationType !== 'unknown' ? `<p><strong>Type:</strong> ${generationType}</p>`: ''}
                    ${promptText ? `<p><strong>Prompt:</strong> ${promptText}</p>` : ''}
                    ${tagsText ? `<p><strong>Tags:</strong> ${tagsText}</p>` : ''}
                    ${lyricsSnippet ? `<p><strong>Lyrics:</strong> ${lyricsSnippet}</p>` : ''}
                    ${song.instrumental ? `<p><strong>Instrumental</strong></p>` : ''}
                 </div>
                <audio controls src="${song.songUrl}" preload="metadata"></audio>
                <p class="song-taskid" title="Click to check status" style="cursor: pointer;">Task ID: ${escapeHTML(song.taskId)}</p>
            `;
            // Add click listener to task ID to populate status tab
            const taskIdElement = item.querySelector('.song-taskid');
             if (taskIdElement) {
                taskIdElement.addEventListener('click', () => {
                    statusTaskIdInput.value = song.taskId;
                    // Switch to status tab
                    tabButtons.forEach(btn => btn.classList.remove('active'));
                    tabContents.forEach(content => content.classList.remove('active'));
                    document.querySelector('.tab-button[data-target="status-tab"]').classList.add('active');
                    document.getElementById('status-tab').classList.add('active');
                    // Trigger status check
                    statusForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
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

    if (totalPages <= 1) return; // No pagination needed

    const createButton = (text, page, disabled) => {
        const button = document.createElement('button');
        button.textContent = text;
        button.disabled = disabled;
        button.addEventListener('click', () => renderGalleryPage(page));
        return button;
    };

    galleryPagination.appendChild(createButton('Previous', currentGalleryPage - 1, currentGalleryPage === 1));

    const pageInfo = document.createElement('span');
    pageInfo.textContent = ` Page ${currentGalleryPage} of ${totalPages} `;
    pageInfo.style.margin = '0 10px';
    galleryPagination.appendChild(pageInfo);

    galleryPagination.appendChild(createButton('Next', currentGalleryPage + 1, currentGalleryPage === totalPages));
}

// --- Database Subscription ---
function handleSongUpdates(songs) {
    console.log("Received updated song list from database:", songs.length);
    // Sort by creation date, newest first (getList should already do this)
    allSongs = songs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    // Re-render the current gallery page (important: only if gallery is active?)
    // Check if gallery tab is active before rendering? Or just always update data and let render check.
     const galleryTabActive = document.getElementById('gallery-tab').classList.contains('active');
     if (galleryTabActive || allSongs.length > 0) { // Render if gallery active or if it's the first load
         renderGalleryPage(currentGalleryPage);
     } else {
         console.log("Gallery not active, data updated in background.");
     }

}

room.collection(SONG_COLLECTION_TYPE).subscribe(handleSongUpdates);

// --- Initial Setup ---
// Activate the first tab by default
if (tabButtons.length > 0 && tabContents.length > 0) {
    tabButtons[0].classList.add('active');
    tabContents[0].classList.add('active');
} else {
    console.error("No tabs found for initial activation.");
}

// Initialize WebSocket connection on load
setupWebSocket();

/* @tweakable Interval in milliseconds to clean up stale task entries from memory */
const STALE_TASK_CLEANUP_INTERVAL = 30 * 60 * 1000; // 30 minutes
/* @tweakable Age threshold in milliseconds for considering a task entry stale */
const STALE_TASK_THRESHOLD = 2 * 60 * 60 * 1000; // 2 hours


// Clean up old tasks from activeTasks occasionally
function cleanupStaleTasks() {
    const now = Date.now();
    let cleanedCount = 0;
    for (const key in activeTasks) {
        // Check temp keys (response div IDs) and actual task IDs
        const isTempKey = key.includes('-response');
        const taskData = activeTasks[key];
        let isStale = false;

        if (isTempKey && !taskData.timestamp) {
            // Temp key entries should be short-lived; remove if older than a few minutes?
             // For simplicity, let's rely on them being deleted when task_id received.
             // If they persist, they are likely errors/orphans.
            // Let's remove temp keys older than 5 mins? Assume stuck.
            if (!taskData.creationTime) taskData.creationTime = now; // Add creation time if missing
            if (now - (taskData.creationTime || now) > 5 * 60 * 1000) {
                 isStale = true;
                 console.log(`Removing potentially stuck temporary task entry ${key}.`);
            }

        } else if (taskData.timestamp) {
             // Actual task entries with timestamps
             if (now - taskData.timestamp > STALE_TASK_THRESHOLD) {
                 isStale = true;
                 console.log(`Removing stale task ${key} from activeTasks (older than ${STALE_TASK_THRESHOLD/1000/60} mins).`);
             }
        }

        if (isStale) {
            delete activeTasks[key];
            cleanedCount++;
        }
    }
     if (cleanedCount > 0) {
         console.log(`Cleaned up ${cleanedCount} stale task entries.`);
     }
}
cleanupStaleTasks(); // Run on load
setInterval(cleanupStaleTasks, STALE_TASK_CLEANUP_INTERVAL); // Run periodically

console.log("Sonauto Showcase Initialized (WebSocket Version)");