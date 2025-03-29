import { API_BASE_URL, DEFAULT_PROMPT_STRENGTH, WEBSOCKET_URL, STATUS_POLL_INTERVAL, DEFAULT_NUM_SONGS, DEFAULT_OUTPUT_FORMAT, SONG_COLLECTION_TYPE, GALLERY_ITEMS_PER_PAGE } from './config.js';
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
const generateResponseOutput = document.getElementById('generate-response').querySelector('code');

const extendForm = document.getElementById('extend-form');
const extendAudioSourceSelect = document.getElementById('extend-audio-source');
const extendAudioUrlGroup = document.getElementById('extend-audio-url-group');
const extendAudioUploadGroup = document.getElementById('extend-audio-upload-group');
const extendResponseOutput = document.getElementById('extend-response').querySelector('code');

const inpaintForm = document.getElementById('inpaint-form');
const inpaintAudioSourceSelect = document.getElementById('inpaint-audio-source');
const inpaintAudioUrlGroup = document.getElementById('inpaint-audio-url-group');
const inpaintAudioUploadGroup = document.getElementById('inpaint-audio-upload-group');
const inpaintResponseOutput = document.getElementById('inpaint-response').querySelector('code');

const statusForm = document.getElementById('status-form');
const statusResponseOutput = document.getElementById('status-response').querySelector('code');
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
    // Ensure outputElement exists before setting textContent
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
    // Ensure outputElement exists before setting textContent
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

// Temporary store for associating task IDs with their original request payloads
let activeTasks = {};

// --- WebSocket Setup and Event Handling ---
function setupWebSocket() {
    // Disconnect previous socket if exists
    if (socket && socket.connected) {
        socket.disconnect();
    }

    console.log(`Attempting to connect to WebSocket at ${WEBSOCKET_URL}...`);
    // Explicitly allow transports, starting with websocket
    socket = io(WEBSOCKET_URL, {
        transports: ['websocket', 'polling'] // Try WebSocket first, fallback to polling
    });

    socket.on('connect', () => {
        console.log('WebSocket connected successfully. ID:', socket.id);
        // Maybe update UI to show connected status
    });

    socket.on('disconnect', (reason) => {
        console.log('WebSocket disconnected:', reason);
        // Maybe update UI to show disconnected status
        // Optionally attempt reconnection or notify user
    });

    socket.on('connect_error', (error) => {
        console.error('WebSocket connection error:', error);
        displayError(generateResponseOutput, { message: `WebSocket connection failed: ${error.message}. Ensure the backend proxy is running and accessible at ${WEBSOCKET_URL}. Check browser console for details.`});
        // Display error prominently, maybe disable forms
    });

    // --- Generic Response/Error Handling ---
    socket.on('task_response', (data) => {
        console.log('Received task_response:', data);
        let outputElement;
        let formId; // Store the ID of the form's response area to associate payload
        switch (data.requestType) {
            case 'generate':
                outputElement = generateResponseOutput;
                formId = 'generate-response'; // Match the ID of the response div
                break;
            case 'extend':
                outputElement = extendResponseOutput;
                formId = 'extend-response';
                break;
            case 'inpaint':
                outputElement = inpaintResponseOutput;
                formId = 'inpaint-response';
                break;
            default: console.warn("Unknown task type in response:", data.requestType); return;
        }
        displayResponse(outputElement, data.response);

        // If a task_id is returned, populate status form, start status check,
        // and store the original payload associated with this task_id
        if (data.response && data.response.task_id) {
            const taskId = data.response.task_id;
            statusTaskIdInput.value = taskId;

            // Retrieve the payload stored temporarily by submitTask using the formId
            const originalPayload = activeTasks[formId];
            if (originalPayload) {
                activeTasks[taskId] = { payload: originalPayload, timestamp: Date.now() }; // Store payload against task ID
                delete activeTasks[formId]; // Clean up temporary storage
                console.log(`Associated payload with taskId ${taskId}`, activeTasks[taskId]);
            } else {
                console.warn(`Could not find original payload for form ${formId} to associate with taskId ${taskId}`);
            }

            // Automatically request status updates for this new task
            requestStatusUpdates(taskId);
        }
    });

    socket.on('status_update', (data) => {
        console.log('Received status_update:', data);
        const currentTaskIdInForm = statusTaskIdInput.value;
        if (data.taskId === currentTaskIdInForm) {
            displayResponse(statusResponseOutput, data.statusData);
            updateStatusDisplay(data.statusData); // Update the history/links part
        } else {
            console.log(`Status update for ${data.taskId} ignored, currently viewing ${currentTaskIdInForm}`);
        }

        // Check if task succeeded and save to database
        if (data.statusData && data.statusData.status === 'SUCCESS') {
            const taskDetails = activeTasks[data.taskId];
            if (taskDetails) {
                console.log(`Task ${data.taskId} succeeded. Saving to database with details:`, data.statusData, taskDetails.payload);
                saveSongToDatabase(data.statusData, taskDetails.payload);
                delete activeTasks[data.taskId]; // Clean up after saving
            } else {
                console.warn(`Task ${data.taskId} succeeded but no original payload found. Cannot save full details to DB.`);
                // Optionally save with partial info if desired
                saveSongToDatabase(data.statusData, null);
                delete activeTasks[data.taskId]; // Still clean up
            }
        } else if (data.statusData && data.statusData.status === 'FAILURE') {
            // Clean up failed task entry
            delete activeTasks[data.taskId];
            console.log(`Task ${data.taskId} failed. Removed from active tasks.`);
        }
    });

    socket.on('api_error', (errorData) => {
        console.error('Received API Error:', errorData);
        let outputElement;
        // Attempt to determine which request caused the error, fallback to a general area
        // Note: This relies on the backend sending back the original request type.
        switch (errorData.requestType) {
            case 'generate': outputElement = generateResponseOutput; break;
            case 'extend': outputElement = extendResponseOutput; break;
            case 'inpaint': outputElement = inpaintResponseOutput; break;
            case 'status': outputElement = statusResponseOutput; break;
            default:
                console.warn("API error for unknown request type:", errorData.requestType, "Displaying in generate tab.");
                outputElement = generateResponseOutput; // Default display area
        }
        if (errorData.context === 'status_polling') {
            outputElement = statusResponseOutput; // Errors during status polling go to the status tab
            statusUpdatesDiv.innerHTML = '<p style="color: red;">Error fetching status updates.</p>';
        }

        displayError(outputElement, errorData); // Use the centralized error display
        // If the error relates to a specific task, maybe clean up activeTasks
        if (errorData.taskId && activeTasks[errorData.taskId]) {
            console.warn(`API error related to task ${errorData.taskId}. Removing from active tasks.`);
            delete activeTasks[errorData.taskId];
        }
    });
}

// --- Function to Send Requests via WebSocket ---
function submitTask(type, payload, outputElement) {
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key.");
        return;
    }
    if (!socket || !socket.connected) {
        alert("WebSocket is not connected. Please ensure the backend is running and refresh the page.");
        return;
    }

    outputElement.textContent = 'Sending request via WebSocket...';
    console.log(`Emitting '${type}_task':`, { apiKey: "key_hidden", payload }); // Avoid logging key

    // Store the payload temporarily, keyed by the output element's ID
    // This will be associated with the task_id when the response comes back
    activeTasks[outputElement.parentElement.id] = payload; // Use parent ID (e.g., 'generate-response')

    socket.emit('submit_task', {
        type: type,
        apiKey: apiKey, // Send the key here
        payload: payload
    });
}

// --- Function to Request Status Updates ---
function requestStatusUpdates(taskId) {
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key to check status.");
        return;
    }
    if (!taskId) {
        alert("Please enter a Task ID to check status.");
        return;
    }
    if (!socket || !socket.connected) {
        alert("WebSocket is not connected. Please ensure the backend is running and refresh the page.");
        return;
    }

    // Clear previous results when requesting a new task's status
    statusResponseOutput.textContent = 'Requesting status updates...';
    statusUpdatesDiv.innerHTML = '';
    songLinksDiv.innerHTML = '';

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
            prompt: originalPayload?.prompt || null,
            tags: originalPayload?.tags || [],
            lyrics: originalPayload?.lyrics || null,
            instrumental: originalPayload?.instrumental || false,
            seed: originalPayload?.seed || null,
            // Add other relevant fields from originalPayload if needed
            // username and created_at are added automatically by WebsimSocket
        };

        try {
            const createdRecord = await room.collection(SONG_COLLECTION_TYPE).create(recordData);
            console.log("Song record created successfully:", createdRecord);
        } catch (error) {
            console.error("Error creating song record in database:", error, "Data:", recordData);
            // Optionally notify the user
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
        formatSelect.addEventListener('change', () => {
            const selectedFormat = formatSelect.value;
            bitRateSelect.disabled = !(selectedFormat === 'mp3' || selectedFormat === 'm4a');
            if (bitRateSelect.disabled) {
                bitRateSelect.value = ''; // Reset bit rate if disabled
            }
        });
        // Initial check
        const initialFormat = formatSelect.value;
        bitRateSelect.disabled = !(initialFormat === 'mp3' || initialFormat === 'm4a');
        if (bitRateSelect.disabled) {
            bitRateSelect.value = ''; // Reset bit rate if disabled
        }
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
        sourceSelect.addEventListener('change', () => {
            if (sourceSelect.value === 'url') {
                urlGroup.style.display = 'block';
                uploadGroup.style.display = 'none';
            } else {
                urlGroup.style.display = 'none';
                uploadGroup.style.display = 'block';
            }
        });
        // Initial state
        if (sourceSelect.value === 'url') {
            urlGroup.style.display = 'block';
            uploadGroup.style.display = 'none';
        } else {
            urlGroup.style.display = 'none';
            uploadGroup.style.display = 'block';
        }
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

    // Remove null/empty values unless required or default
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            if (!['lyrics', 'prompt', 'seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
                // delete payload[key]; // Be careful with auto-deleting fields
            } else if (payload[key] === null) {
                delete payload[key]; // Only delete if explicitly null and optional
            }
        }
    });
    // Ensure at least one of tags, lyrics, or prompt is present
    if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
        alert("Please provide at least one of: Tags, Lyrics, or Prompt.");
        return; // Stop submission
    }

    submitTask('generate', payload, generateResponseOutput);
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const audioSource = document.getElementById('extend-audio-source').value;
    const audioUrlInput = document.getElementById('extend-audio-url');
    const audioFileInput = document.getElementById('extend-audio-file');
    let audioData = {};

    // Handle audio source (URL or Base64)
    try {
        if (audioSource === 'url') {
            if (!audioUrlInput.value) {
                alert("Please provide an Audio URL."); return;
            }
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files || audioFileInput.files.length === 0) {
                alert("Please select an audio file to upload."); return;
            }
            // Show loading indicator while reading file
            extendResponseOutput.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
            extendResponseOutput.textContent = 'Audio file read successfully. Sending request...'; // Update status
        }
    } catch (error) {
        displayError(extendResponseOutput, { message: `Error reading file: ${error.message}` });
        return;
    }

    const payload = {
        ...audioData, // Add audio_url or audio_base64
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
        extend_duration: parseFloat(document.getElementById('extend-duration').value) || null, // API requires float
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) // Defaults to 0.0 if not provided or invalid
    };

    // Validation for extend_duration
    if (payload.extend_duration === null) { alert("Please specify the Extend Duration."); return; }
    if (payload.extend_duration < 0 || payload.extend_duration > 85.0) { alert("Extend Duration must be between 0 and 85.0 seconds."); return; }

    // Remove null/empty optional values
    Object.keys(payload).forEach(key => {
        if ((payload[key] === null || payload[key] === '') && !['audio_url', 'audio_base64', 'side', 'extend_duration'].includes(key)) { // Keep required ones
            if (payload[key] === null) delete payload[key];
        }
    });
    if (!payload.instrumental && !payload.tags?.length && !payload.lyrics && !payload.prompt) { alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental extension."); return; }

    submitTask('extend', payload, extendResponseOutput);
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const audioSource = document.getElementById('inpaint-audio-source').value;
    const audioUrlInput = document.getElementById('inpaint-audio-url');
    const audioFileInput = document.getElementById('inpaint-audio-file');
    let audioData = {};

    // Handle audio source (URL or Base64)
    try {
        if (audioSource === 'url') {
            if (!audioUrlInput.value) { alert("Please provide an Audio URL."); return; }
            audioData.audio_url = audioUrlInput.value;
        } else {
            if (!audioFileInput.files || audioFileInput.files.length === 0) { alert("Please select an audio file to upload."); return; }
            // Show loading indicator while reading file
            inpaintResponseOutput.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
            inpaintResponseOutput.textContent = 'Audio file read successfully. Sending request...'; // Update status
        }
    } catch (error) {
        displayError(inpaintResponseOutput, { message: `Error reading file: ${error.message}` });
        return;
    }

    const start = parseFloat(document.getElementById('inpaint-sections-start').value);
    const end = parseFloat(document.getElementById('inpaint-sections-end').value);
    const lyrics = document.getElementById('inpaint-lyrics').value;

    if (isNaN(start) || isNaN(end) || start < 0 || end <= start) { alert("Please enter valid start and end times for the section (end must be greater than start)."); return; }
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
        sections: [[start, end]], // API expects array of arrays
        selection_crop: document.getElementById('inpaint-selection-crop').checked
    };

    // Remove null/empty optional values
    Object.keys(payload).forEach(key => {
        if ((payload[key] === null || payload[key] === '') && !['lyrics', 'sections', 'audio_url', 'audio_base64'].includes(key)) { // Keep required
            if (payload[key] === null) delete payload[key];
        }
    });

    submitTask('inpaint', payload, inpaintResponseOutput);
});

// --- Status Checking Form ---
// No longer polls, just tells the backend to start sending updates for a task ID
statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value;
    requestStatusUpdates(taskId);
});

// --- Status Display Update Function ---
// (This function now gets called by the 'status_update' WebSocket event handler)
function updateStatusDisplay(data) {
    // Don't clear here, append or manage history intelligently if needed
    // statusUpdatesDiv.innerHTML = ''; // Let's append new statuses instead
    songLinksDiv.innerHTML = ''; // Clear old links

    const statusHistory = data.status_history || [{ status: data.status, timestamp: new Date().toISOString() }]; // Use history if available

    // Clear existing content before redrawing history (optional, could append)
    statusUpdatesDiv.innerHTML = '';

    statusHistory.slice().reverse().forEach(update => { // Show latest first
        const p = document.createElement('p');
        p.classList.add(`status-${update.status.replace(/ /g, '_')}`); // Replace spaces for CSS class names
        const timestamp = new Date(update.timestamp).toLocaleString();
        p.textContent = `${timestamp}: ${update.status}`;
        statusUpdatesDiv.appendChild(p); // Append new status updates
    });

    // Display song links if successful
    if (data.status === 'SUCCESS' && data.song_paths && data.song_paths.length > 0) {
        data.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download Song ${index + 1}`;
            a.target = '_blank'; // Open in new tab
            a.rel = 'noopener noreferrer';
            songLinksDiv.appendChild(a);
        });
    } else if (data.status === 'FAILURE') {
        // Optionally display failure message more prominently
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
# Read poll interval from environment or use default from config.js
STATUS_POLL_INTERVAL_SECONDS = int(os.environ.get('STATUS_POLL_INTERVAL', 5000)) / 1000.0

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
    max_errors = 3 # Stop polling after this many consecutive errors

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
            if consecutive_errors >= max_errors:
                logging.warning(f"[SID: {sid}] Stopping polling for task {task_id} due to {max_errors} consecutive errors.")
                break # Stop polling after too many errors
            time.sleep(STATUS_POLL_INTERVAL_SECONDS * 2) # Wait longer after error
            continue # Try again after delay

        # Reset error count on success
        consecutive_errors = 0

        current_status = status_data.get('status')
        logging.info(f"[SID: {sid}] Status for task {task_id}: {current_status}")

        # Emit update only if status changed or first time
        # if current_status != last_status: # Only send changes? No, send full update each time for simplicity.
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

    response_data, status_code = call_sonauto_api(endpoint, method='POST', api_key=api_key, payload=payload)

    # Send response back to the specific client
    if status_code < 400:
        logging.info(f"[SID: {sid}] Task submission successful for type {task_type}. Task ID: {response_data.get('task_id')}")
        emit('task_response', {
            'requestType': task_type,
            'response': response_data
        }, to=sid)
        # Automatically start status polling if task_id received
        if response_data.get('task_id'):
            handle_get_status({'apiKey': api_key, 'taskId': response_data['task_id']}, sid_override=sid) # Start polling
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

    # Add Bearer prefix if missing
    if not api_key.startswith('Bearer '):
        api_key = f'Bearer {api_key}'

    # Stop any previous polling for the same task *for this client*
    stop_polling_for_task(sid, task_id)

    # Check if polling is already active for this task/client (shouldn't be due to stop above, but belt-and-suspenders)
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            logging.info(f"[SID: {sid}] Polling already active for task {task_id}. No action needed.")
            return # Already polling

    # Start a new polling thread
    logging.info(f"[SID: {sid}] Initiating new polling thread for task: {task_id}")
    poll_thread = threading.Thread(target=poll_status_task, args=(sid, api_key, task_id), daemon=True)

    # Store the thread object
    with poll_lock:
        if sid not in active_status_polls:
            active_status_polls[sid] = {}
        active_status_polls[sid][task_id] = poll_thread

    poll_thread.start()
    logging.info(f"[SID: {sid}] Polling thread started for task: {task_id}")
    # Initial status is fetched by the thread itself


# --- Simple HTTP Route for Health Check / Info ---
@app.route('/')
def index():
    return jsonify({
        "message": "Sonauto Backend Proxy Running (WebSocket Ready)",
        "status_polling_interval_seconds": STATUS_POLL_INTERVAL_SECONDS,
        "active_clients": len(active_status_polls),
        "active_polls_total": sum(len(tasks) for tasks in active_status_polls.values())
    })

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    logging.info(f"Starting Flask-SocketIO server on host 0.0.0.0, port {port}")
    # Use socketio.run to handle both HTTP and WebSocket traffic
    socketio.run(app, host='0.0.0.0', port=port, debug=False, use_reloader=False) # debug=True can cause issues with threads/sockets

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

    // Generate the zip file and trigger download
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

            // Basic escaping function (replace with a more robust one if needed)
            const escapeHTML = (str) => str ? str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;') : '';

            const promptText = escapeHTML(song.prompt);
            const tagsText = Array.isArray(song.tags) ? escapeHTML(song.tags.join(', ')) : '';
            const lyricsSnippet = escapeHTML(song.lyrics ? song.lyrics.substring(0, 100) + (song.lyrics.length > 100 ? '...' : '') : '');


            item.innerHTML = `
                <div class="song-creator">
                    <img src="https://images.websim.ai/avatar/${song.username}" alt="${song.username}'s avatar" loading="lazy">
                    <span>${escapeHTML(song.username)}</span>
                    <span class="song-timestamp">${new Date(song.created_at).toLocaleString()}</span>
                 </div>
                <div class="song-details">
                    ${promptText ? `<p><strong>Prompt:</strong> ${promptText}</p>` : ''}
                    ${tagsText ? `<p><strong>Tags:</strong> ${tagsText}</p>` : ''}
                    ${lyricsSnippet ? `<p><strong>Lyrics:</strong> ${lyricsSnippet}</p>` : ''}
                    ${song.instrumental ? `<p><strong>Instrumental</strong></p>` : ''}
                 </div>
                <audio controls src="${song.songUrl}" preload="metadata"></audio>
                <p class="song-taskid">Task ID: ${escapeHTML(song.taskId)}</p>
            `;
            galleryContent.appendChild(item);
        });
    }
    renderPaginationControls();
}

function renderPaginationControls() {
    galleryPagination.innerHTML = ''; // Clear previous controls
    const totalPages = Math.ceil(allSongs.length / GALLERY_ITEMS_PER_PAGE);

    if (totalPages <= 1) {
        return; // No pagination needed for 1 or 0 pages
    }

    // Previous Button
    const prevButton = document.createElement('button');
    prevButton.textContent = 'Previous';
    prevButton.disabled = currentGalleryPage === 1;
    prevButton.addEventListener('click', () => {
        if (currentGalleryPage > 1) {
            renderGalleryPage(currentGalleryPage - 1);
        }
    });
    galleryPagination.appendChild(prevButton);

    // Page Info
    const pageInfo = document.createElement('span');
    pageInfo.textContent = ` Page ${currentGalleryPage} of ${totalPages} `;
    pageInfo.style.margin = '0 10px';
    galleryPagination.appendChild(pageInfo);

    // Next Button
    const nextButton = document.createElement('button');
    nextButton.textContent = 'Next';
    nextButton.disabled = currentGalleryPage === totalPages;
    nextButton.addEventListener('click', () => {
        if (currentGalleryPage < totalPages) {
            renderGalleryPage(currentGalleryPage + 1);
        }
    });
    galleryPagination.appendChild(nextButton);
}

// --- Database Subscription ---
function handleSongUpdates(songs) {
    console.log("Received updated song list from database:", songs);
    // Sort by creation date, newest first (getList already does this, but good practice)
    allSongs = songs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    // Re-render the current page with the updated list
    renderGalleryPage(currentGalleryPage);
}

room.collection(SONG_COLLECTION_TYPE).subscribe(handleSongUpdates);

// --- Initial Setup ---
// Activate the first tab by default
if (tabButtons.length > 0) {
    tabButtons[0].classList.add('active');
}
if (tabContents.length > 0) {
    tabContents[0].classList.add('active');
}

// Initialize WebSocket connection on load
setupWebSocket();

// Clean up old tasks from activeTasks occasionally (e.g., on page load or periodically)
function cleanupStaleTasks() {
    const now = Date.now();
    const staleThreshold = 2 * 60 * 60 * 1000; // 2 hours
    for (const taskId in activeTasks) {
        if (taskId.startsWith('task_') || taskId.startsWith('tmp_')) { // Check if it's likely a task ID or temp form ID key
            if (activeTasks[taskId]?.timestamp && (now - activeTasks[taskId].timestamp > staleThreshold)) {
                console.log(`Removing stale task ${taskId} from activeTasks.`);
                delete activeTasks[taskId];
            } else if (!activeTasks[taskId]?.timestamp && !taskId.includes('-response')) {
                // Clean up tasks stored without timestamp if they seem old (heuristic)
                console.log(`Removing potentially stale task ${taskId} (no timestamp) from activeTasks.`);
                delete activeTasks[taskId];
            }
        }
    }
}
cleanupStaleTasks(); // Run on load
// Optionally: setInterval(cleanupStaleTasks, 30 * 60 * 1000); // Run every 30 mins