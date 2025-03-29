import { API_BASE_URL, DEFAULT_PROMPT_STRENGTH } from './config.js';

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

const downloadBackendButton = document.getElementById('download-backend-button');

// --- Helper Functions ---

function getApiKey() {
    return apiKeyInput.value.trim();
}

function displayResponse(outputElement, data) {
    outputElement.textContent = JSON.stringify(data, null, 2);
}

function displayError(outputElement, error) {
    console.error("API Error:", error);
    const message = error.message || 'An unknown error occurred.';
    let responseText = '{}';
    if (error instanceof Response && error.body) {
        // Try to read response body for more details if available
        error.text().then(text => {
             outputElement.textContent = `Error: ${message}\n\nResponse Body:\n${text || '(empty)'}`;
        }).catch(() => {
             outputElement.textContent = `Error: ${message}\n(Could not read error response body)`;
        });
    } else {
         outputElement.textContent = `Error: ${message}`;
    }


}

function parseTags(tagsString) {
    return tagsString.split(',').map(tag => tag.trim()).filter(tag => tag);
}

async function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            // result includes 'data:audio/...;base64,' prefix, remove it
            const base64String = reader.result.split(',')[1];
            resolve(base64String);
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(file);
    });
}

// --- API Call Function ---
async function makeApiCall(endpoint, payload, outputElement) {
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key.");
        return;
    }

    outputElement.textContent = 'Loading...'; // Indicate loading

    try {
        const response = await fetch(`${API_BASE_URL}${endpoint}`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const responseData = await response.json();

        if (!response.ok) {
            // Throw an error object that includes the response for better debugging
            const error = new Error(`HTTP error! status: ${response.status}`);
            error.response = response; // Attach response
            error.responseData = responseData; // Attach parsed JSON data if available
             // Try to extract a specific error message from common API response structures
             let detail = responseData.detail;
             if (typeof detail === 'object' && detail !== null) {
                 // Handle cases like FastAPI validation errors
                 if (Array.isArray(detail)) {
                     error.message = detail.map(d => `${d.loc ? d.loc.join('.') + ': ' : ''}${d.msg}`).join('; ');
                 } else if (detail.message) {
                     error.message = detail.message;
                 }
             } else if (typeof detail === 'string') {
                 error.message = detail;
             }

            throw error;
        }

        displayResponse(outputElement, responseData);

        // If a task_id is returned, automatically populate the status form
        if (responseData.task_id) {
            document.getElementById('status-task-id').value = responseData.task_id;
            // Optionally, trigger status check immediately
            // fetchStatus(responseData.task_id);
        }

    } catch (error) {
        // Handle fetch errors (network issues) and API errors thrown above
        let errorMessage = error.message || 'An unknown error occurred.';
        if(error.responseData && error.responseData.detail) {
             // Use the detailed message if available
             errorMessage = typeof error.responseData.detail === 'string' ? error.responseData.detail : JSON.stringify(error.responseData.detail);
        }
        displayError(outputElement, `API Call Failed: ${errorMessage}`);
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
        num_songs: parseInt(document.getElementById('generate-num-songs').value) || 1,
        output_format: document.getElementById('generate-output-format').value || 'ogg',
        output_bit_rate: parseInt(document.getElementById('generate-output-bit-rate').value) || null
    };

    // Remove null/empty values unless required or default
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            // Keep required or specific keys even if empty/null based on API docs
             if (!['lyrics', 'prompt', 'seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
               // delete payload[key]; // Careful: might delete required fields if logic is complex
            } else if(payload[key] === null) {
                 delete payload[key]; // Only delete if explicitly null and optional
            }
        }
         // Ensure at least one of tags, lyrics, or prompt is present
        if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
             alert("Please provide at least one of: Tags, Lyrics, or Prompt.");
             return; // Stop submission
        }
    });


    await makeApiCall('/generations', payload, generateResponseOutput);
});

// Extend Form Submission
extendForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const audioSource = document.getElementById('extend-audio-source').value;
    const audioUrlInput = document.getElementById('extend-audio-url');
    const audioFileInput = document.getElementById('extend-audio-file');
    let audioData = {};

    if (audioSource === 'url') {
        if (!audioUrlInput.value) {
            alert("Please provide an Audio URL.");
            return;
        }
        audioData.audio_url = audioUrlInput.value;
    } else {
        if (!audioFileInput.files || audioFileInput.files.length === 0) {
            alert("Please select an audio file to upload.");
            return;
        }
        try {
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
        } catch (error) {
            displayError(extendResponseOutput, `Error reading file: ${error.message}`);
            return;
        }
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
        num_songs: parseInt(document.getElementById('extend-num-songs').value) || 1,
        output_format: document.getElementById('extend-output-format').value || 'ogg',
        output_bit_rate: parseInt(document.getElementById('extend-output-bit-rate').value) || null,
        side: document.getElementById('extend-side').value,
        extend_duration: parseFloat(document.getElementById('extend-duration').value) || null, // API requires float
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) // Defaults to 0.0 if not provided or invalid
    };

     // Validation for extend_duration
    if (payload.extend_duration === null) {
        alert("Please specify the Extend Duration.");
        return;
    }
     if (payload.extend_duration < 0 || payload.extend_duration > 85.0) {
        alert("Extend Duration must be between 0 and 85.0 seconds.");
        return;
     }


    // Remove null/empty values similar to generate
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            if (!['lyrics', 'prompt', 'seed', 'webhook_url', 'output_bit_rate', 'audio_url', 'audio_base64'].includes(key)) {
                 // Careful with deletions
            } else if (payload[key] === null) {
                delete payload[key];
            }
        }
         // Ensure at least one of tags, lyrics, or prompt is present (unless instrumental)
         if (!payload.instrumental && !payload.tags?.length && !payload.lyrics && !payload.prompt) {
             alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental extension.");
             return; // Stop submission
         }
         // Instrumental checks might be needed based on API specifics
    });

    await makeApiCall('/generations/extend', payload, extendResponseOutput);
});

// Inpaint Form Submission
inpaintForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const audioSource = document.getElementById('inpaint-audio-source').value;
    const audioUrlInput = document.getElementById('inpaint-audio-url');
    const audioFileInput = document.getElementById('inpaint-audio-file');
    let audioData = {};

    if (audioSource === 'url') {
        if (!audioUrlInput.value) {
            alert("Please provide an Audio URL.");
            return;
        }
        audioData.audio_url = audioUrlInput.value;
    } else {
        if (!audioFileInput.files || audioFileInput.files.length === 0) {
            alert("Please select an audio file to upload.");
            return;
        }
         try {
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
        } catch (error) {
            displayError(inpaintResponseOutput, `Error reading file: ${error.message}`);
            return;
        }
    }


    const start = parseFloat(document.getElementById('inpaint-sections-start').value);
    const end = parseFloat(document.getElementById('inpaint-sections-end').value);
    const lyrics = document.getElementById('inpaint-lyrics').value;

    if (isNaN(start) || isNaN(end) || start < 0 || end <= start) {
        alert("Please enter valid start and end times for the section (end must be greater than start).");
        return;
    }
    if (!lyrics) {
        alert("Lyrics are required for inpainting.");
        return;
    }

    const payload = {
        ...audioData,
        tags: parseTags(document.getElementById('inpaint-tags').value),
        lyrics: lyrics, // Required
        prompt: document.getElementById('inpaint-prompt').value || null,
        instrumental: document.getElementById('inpaint-instrumental').checked,
        prompt_strength: parseFloat(document.getElementById('inpaint-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('inpaint-seed').value) || null,
        webhook_url: document.getElementById('inpaint-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('inpaint-num-songs').value) || 1,
        output_format: document.getElementById('inpaint-output-format').value || 'ogg',
        output_bit_rate: parseInt(document.getElementById('inpaint-output-bit-rate').value) || null,
        sections: [[start, end]], // API expects array of arrays
        selection_crop: document.getElementById('inpaint-selection-crop').checked
    };

    // Remove null/empty optional values
     Object.keys(payload).forEach(key => {
        if ((payload[key] === null || payload[key] === '') && !['lyrics', 'sections', 'audio_url', 'audio_base64'].includes(key)) {
             delete payload[key];
        }
    });

    await makeApiCall('/generations/inpaint', payload, inpaintResponseOutput);
});


// --- Status Checking ---
let statusIntervalId = null;
let currentTaskId = null;

async function fetchStatus(taskId) {
    const apiKey = getApiKey();
    if (!apiKey) {
        alert("Please enter your API Key to check status.");
        return;
    }
     if (!taskId) {
        alert("Please enter a Task ID to check status.");
        return;
     }

    // Clear previous results if checking a new task
    if (taskId !== currentTaskId) {
         statusResponseOutput.textContent = 'Loading status...';
         statusUpdatesDiv.innerHTML = '';
         songLinksDiv.innerHTML = '';
         if (statusIntervalId) {
            clearInterval(statusIntervalId);
            statusIntervalId = null;
         }
         currentTaskId = taskId;
    } else {
        // If checking the same task again, just indicate refresh
        statusResponseOutput.textContent = 'Refreshing status...';
    }


    try {
        const response = await fetch(`${API_BASE_URL}/generations/${taskId}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${apiKey}`
            }
        });

        const data = await response.json();

        if (!response.ok) {
            // Throw error similar to POST requests
             const error = new Error(`HTTP error! status: ${response.status}`);
             error.response = response;
             error.responseData = data;
              // Try to extract a specific error message
             let detail = data.detail;
             if (typeof detail === 'object' && detail !== null) {
                 if (Array.isArray(detail)) {
                     error.message = detail.map(d => `${d.loc ? d.loc.join('.') + ': ' : ''}${d.msg}`).join('; ');
                 } else if (detail.message) {
                     error.message = detail.message;
                 }
             } else if (typeof detail === 'string') {
                 error.message = detail;
             }
            throw error;
        }

        displayResponse(statusResponseOutput, data);
        updateStatusDisplay(data);


         // Stop polling if generation is complete (success or failure)
        const finalStatus = data.status === 'SUCCESS' || data.status === 'FAILURE';
        if (finalStatus && statusIntervalId) {
             clearInterval(statusIntervalId);
             statusIntervalId = null;
             console.log("Polling stopped for task:", taskId);
        } else if (!finalStatus && !statusIntervalId) {
            // Start polling if not already polling and not final status
            console.log("Starting polling for task:", taskId);
            statusIntervalId = setInterval(() => fetchStatus(taskId), 5000); // Poll every 5 seconds
        }


    } catch (error) {
         let errorMessage = error.message || 'An unknown error occurred.';
         if(error.responseData && error.responseData.detail) {
             errorMessage = typeof error.responseData.detail === 'string' ? error.responseData.detail : JSON.stringify(error.responseData.detail);
         }
        displayError(statusResponseOutput, `Status Check Failed: ${errorMessage}`);
        // Stop polling on error
        if (statusIntervalId) {
            clearInterval(statusIntervalId);
            statusIntervalId = null;
        }
        currentTaskId = null; // Reset current task ID on error
    }
}

function updateStatusDisplay(data) {
    statusUpdatesDiv.innerHTML = ''; // Clear previous updates for simplicity, or append if desired
    songLinksDiv.innerHTML = '';

    const statusHistory = data.status_history || [{ status: data.status, timestamp: new Date().toISOString() }]; // Use history if available

     // Display status history
    statusHistory.forEach(update => {
        const p = document.createElement('p');
        p.classList.add(`status-${update.status}`);
        const timestamp = new Date(update.timestamp).toLocaleString();
        p.textContent = `${timestamp}: ${update.status}`;
         // Prepend new status updates
         if (statusUpdatesDiv.firstChild) {
             statusUpdatesDiv.insertBefore(p, statusUpdatesDiv.firstChild);
         } else {
             statusUpdatesDiv.appendChild(p);
         }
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
    }
}


statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = document.getElementById('status-task-id').value;
    fetchStatus(taskId);
});

// --- Download Backend ---

downloadBackendButton.addEventListener('click', async () => {
    const zip = new JSZip();

    // Add Python backend file (app.py)
    const appPyContent = `
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import requests
import os
import logging

app = Flask(__name__)
CORS(app) # Allow requests from the frontend domain

# Configure logging
logging.basicConfig(level=logging.INFO)

# --- Configuration ---
# Ideally, load API key from environment variable or secure config
# For simplicity here, it expects the key from the frontend request header
SONAUTO_API_BASE = "https://api.sonauto.ai/v1"

# --- Routes ---

@app.route('/')
def index():
    # Simple route to check if the server is running
    return jsonify({"message": "Sonauto Backend Proxy Running"})

@app.route('/generations', methods=['POST'])
@app.route('/generations/extend', methods=['POST'])
@app.route('/generations/inpaint', methods=['POST'])
def proxy_generation():
    """Proxies generation requests to the Sonauto API."""
    api_key = request.headers.get('Authorization')
    if not api_key:
        return jsonify({"error": "Authorization header missing"}), 401

    # Determine the correct Sonauto endpoint based on the request path
    endpoint_suffix = request.path # e.g., '/generations', '/generations/extend'
    target_url = f"{SONAUTO_API_BASE}{endpoint_suffix}"

    try:
        payload = request.get_json()
        if not payload:
             return jsonify({"error": "Request body must be JSON"}), 400

        logging.info(f"Proxying request to: {target_url}")
        # logging.debug(f"Payload: {payload}") # Be careful logging potentially sensitive data like lyrics

        headers = {
            "Authorization": api_key,
            "Content-Type": "application/json"
        }

        response = requests.post(target_url, json=payload, headers=headers)
        response.raise_for_status() # Raise HTTPError for bad responses (4xx or 5xx)

        return jsonify(response.json()), response.status_code

    except requests.exceptions.RequestException as e:
        logging.error(f"Error proxying request to Sonauto: {e}")
        # Try to return Sonauto's error message if possible
        error_detail = "Error connecting to Sonauto API."
        if e.response is not None:
             try:
                 error_detail = e.response.json().get('detail', error_detail)
             except ValueError: # Handle cases where response is not JSON
                 error_detail = e.response.text
             return jsonify({"error": "Sonauto API error", "detail": error_detail}), e.response.status_code
        else:
            return jsonify({"error": "Network error contacting Sonauto API"}), 503 # Service Unavailable

    except Exception as e:
        logging.exception("An unexpected error occurred during generation proxy.") # Log full traceback
        return jsonify({"error": "Internal server error"}), 500


@app.route('/generations/<task_id>', methods=['GET'])
def proxy_status(task_id):
    """Proxies status check requests to the Sonauto API."""
    api_key = request.headers.get('Authorization')
    if not api_key:
        return jsonify({"error": "Authorization header missing"}), 401

    target_url = f"{SONAUTO_API_BASE}/generations/{task_id}"

    try:
        logging.info(f"Proxying status request for task {task_id} to: {target_url}")

        headers = {
            "Authorization": api_key
        }

        response = requests.get(target_url, headers=headers)
        response.raise_for_status()

        return jsonify(response.json()), response.status_code

    except requests.exceptions.RequestException as e:
        logging.error(f"Error proxying status request to Sonauto: {e}")
        error_detail = "Error connecting to Sonauto API."
        if e.response is not None:
             try:
                 error_detail = e.response.json().get('detail', error_detail)
             except ValueError:
                  error_detail = e.response.text
             return jsonify({"error": "Sonauto API error", "detail": error_detail}), e.response.status_code
        else:
            return jsonify({"error": "Network error contacting Sonauto API"}), 503

    except Exception as e:
        logging.exception("An unexpected error occurred during status proxy.")
        return jsonify({"error": "Internal server error"}), 500


if __name__ == '__main__':
    # Use environment variable for port or default to 5000
    port = int(os.environ.get('PORT', 5000))
    # Run on 0.0.0.0 to make it accessible on the network
    # For production, consider using a proper WSGI server like Gunicorn
    app.run(host='0.0.0.0', port=port, debug=False) # Turn debug off for production/sharing
`;
    zip.file("app.py", appPyContent);

    // Add requirements.txt
    const requirementsContent = `
Flask>=2.0
requests>=2.25
Flask-Cors>=3.0
`;
    zip.file("requirements.txt", requirementsContent);

    // Add a README
    const readmeContent = `
# Sonauto API Backend Proxy

This simple Flask server acts as a proxy between the frontend UI and the official Sonauto API (https://api.sonauto.ai).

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

By default, the server will run on \`http://127.0.0.1:5000\`. It listens on \`0.0.0.0\` so it can be accessed from other devices on your local network if needed (use your machine's local IP address instead of 127.0.0.1 in that case).

## Frontend Configuration

1.  Make sure the frontend code (HTML/CSS/JS) is served (e.g., using a simple HTTP server or by opening the \`index.html\` file directly in some browsers, though CORS issues might arise).
2.  In the \`config.js\` file of the frontend, update the \`API_BASE_URL\` to point to your running backend server:
    \`\`\`javascript
    /* @tweakable Base URL for the backend API proxy */
    export const API_BASE_URL = "http://127.0.0.1:5000";
    \`\`\`
3.  Open the frontend \`index.html\` in your browser. Enter your Sonauto API key in the Authentication section.
4.  Use the forms to make requests. The requests will go to your local Python server, which will then forward them to the Sonauto API using your key.

## Security Note

This proxy server expects the Sonauto API key to be sent in the \`Authorization\` header from the frontend. This is simpler for this example, but **not recommended for production environments** where the backend should ideally handle the API key securely (e.g., loaded from environment variables on the server) and not expose it to the client-side.
`;
    zip.file("README.md", readmeContent);


    // Generate the zip file and trigger download
    try {
        const content = await zip.generateAsync({ type: "blob" });
        saveAs(content, "sonauto_backend_proxy.zip");
    } catch (error) {
        console.error("Error generating zip file:", error);
        alert("Failed to generate backend zip file.");
    }
});

// --- Initial Setup ---
// Activate the first tab by default
if (tabButtons.length > 0) {
    tabButtons[0].classList.add('active');
}
if (tabContents.length > 0) {
    tabContents[0].classList.add('active');
}

