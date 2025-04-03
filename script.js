import { API_BASE_URL, DEFAULT_PROMPT_STRENGTH, WEBSOCKET_URL, STATUS_POLL_INTERVAL, DEFAULT_NUM_SONGS, DEFAULT_OUTPUT_FORMAT, GALLERY_TITLE, GALLERY_MAX_DISPLAY, GALLERY_SORT_NEWEST_FIRST, GALLERY_ENABLE_LIKES, GALLERY_LIKES_ONCE_PER_USER, GALLERY_ENABLE_DETAILED_VIEW, DETAILED_VIEW_HEIGHT, DETAILED_VIEW_WIDTH, ATTRIBUTION_TEXT, ATTRIBUTION_BACKGROUND_COLOR, ATTRIBUTION_TEXT_COLOR, ATTRIBUTION_FONT_SIZE, ATTRIBUTION_PADDING, ATTRIBUTION_BORDER_RADIUS, ATTRIBUTION_LOGO_WIDTH, ATTRIBUTION_LOGO_MARGIN, ATTRIBUTION_BORDER_WIDTH, ATTRIBUTION_BORDER_COLOR, ATTRIBUTION_TOP_POSITION, ATTRIBUTION_RIGHT_POSITION, AUTO_SUBSCRIBE_STATUS, STORE_STATUS_HISTORY, MAX_STATUS_HISTORY, STORE_PROMPT_DATA, PROMPT_DATA_FIELDS, ENABLE_TASK_STORAGE, MAX_TASK_STORAGE, DEFAULT_TAGS, GALLERY_LOADING_TEXT, GALLERY_EMPTY_TEXT } from './config.js';
import { io } from "socket.io-client";

// --- Socket.IO Connection ---
let socket; // Declare socket variable
let room; // WebsimSocket for database records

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
const galleryContainer = document.getElementById('gallery-songs');
const galleryTitle = document.getElementById('gallery-title');
const galleryRefreshButton = document.getElementById('gallery-refresh');
const gallerySortSelect = document.getElementById('gallery-sort');

const downloadBackendButton = document.getElementById('download-backend-button');

// --- Helper Functions ---
function getApiKey() {
    return apiKeyInput.value.trim();
}

function displayResponse(outputElement, data) {
    outputElement.textContent = JSON.stringify(data, null, 2);
}

function displayError(outputElement, errorData) {
    console.error("API/Socket Error:", errorData);
    const message = errorData.message || errorData.error || 'An unknown error occurred.';
    const detail = errorData.detail ? `\nDetail: ${JSON.stringify(errorData.detail)}` : '';
    outputElement.textContent = `Error: ${message}${detail}`;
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

// Add modal container to the DOM for detailed song view
function initDetailedView() {
    if (GALLERY_ENABLE_DETAILED_VIEW) {
        // Create modal overlay
        const modalOverlay = document.createElement('div');
        modalOverlay.className = 'modal-overlay';
        modalOverlay.id = 'song-detail-modal';

        // Create modal content
        const modalContent = document.createElement('div');
        modalContent.className = 'modal-content';
        modalContent.style.width = `${DETAILED_VIEW_WIDTH}px`;
        modalContent.style.maxHeight = `${DETAILED_VIEW_HEIGHT}px`;

        // Create close button
        const closeButton = document.createElement('button');
        closeButton.className = 'modal-close';
        closeButton.innerHTML = '&times;';
        closeButton.addEventListener('click', () => {
            modalOverlay.classList.remove('active');
        });

        // Song details container
        const songDetails = document.createElement('div');
        songDetails.id = 'song-details-container';

        // Append elements
        modalContent.appendChild(closeButton);
        modalContent.appendChild(songDetails);
        modalOverlay.appendChild(modalContent);
        document.body.appendChild(modalOverlay);

        // Close modal when clicking outside
        modalOverlay.addEventListener('click', (e) => {
            if (e.target === modalOverlay) {
                modalOverlay.classList.remove('active');
            }
        });
    }
}

// Function to show detailed view of a song
function showSongDetails(song) {
    if (!GALLERY_ENABLE_DETAILED_VIEW) return;

    const modal = document.getElementById('song-detail-modal');
    const container = document.getElementById('song-details-container');

    // Clear previous content
    container.innerHTML = '';

    // Create header section
    const header = document.createElement('div');
    header.className = 'song-details-header';

    const title = document.createElement('h2');
    title.className = 'song-details-title';
    title.textContent = song.title || 'Untitled Song';

    const meta = document.createElement('div');
    meta.className = 'song-details-meta';
    meta.innerHTML = `
        <span>Created by ${song.username || 'Anonymous'} on ${new Date(song.created_at).toLocaleDateString()}</span>
        <span>${song.likes || 0} ${song.likes === 1 ? 'like' : 'likes'}</span>
    `;

    header.appendChild(title);
    header.appendChild(meta);

    // Create audio player
    const audio = document.createElement('audio');
    audio.className = 'song-details-audio';
    audio.controls = true;
    audio.src = song.audio_url;

    // Create prompt section if exists
    let promptSection = '';
    if (song.prompt && song.prompt.trim()) {
        promptSection = `
            <div class="song-details-section">
                <h3>Prompt</h3>
                <div class="song-details-prompt">${song.prompt}</div>
            </div>
        `;
    }

    // Create tags section
    let tagsHtml = '';
    if (song.tags && song.tags.length > 0) {
        tagsHtml = '<div class="song-details-tags">';
        song.tags.forEach(tag => {
            tagsHtml += `<span class="song-details-tag">${tag}</span>`;
        });
        tagsHtml += '</div>';
    }

    // Create lyrics section if exists
    let lyricsSection = '';
    if (song.lyrics && song.lyrics.trim()) {
        lyricsSection = `
            <div class="song-details-section">
                <h3>Lyrics</h3>
                <div class="song-details-lyrics">${song.lyrics.replace(/\n/g, '<br>')}</div>
            </div>
        `;
    }

    // Create status history section if exists
    let statusHistorySection = '';
    if (song.status_history && song.status_history.length > 0) {
        let statusHtml = '<div class="song-details-status-history">';
        song.status_history.slice().reverse().forEach(status => { // Show latest first
            const timestamp = new Date(status.timestamp).toLocaleString();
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

    // Create prompt data section if exists
    let promptDataSection = '';
    if (song.prompt_data && Object.keys(song.prompt_data).length > 0) {
        promptDataSection = `
            <div class="song-details-section">
                <h3>Generation Parameters</h3>
                <pre class="song-details-prompt-data">${JSON.stringify(song.prompt_data, null, 2)}</pre>
            </div>
        `;
    }

    // Assemble all sections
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

    // Show modal
    modal.classList.add('active');
}

// --- Initialize Database Connection ---
function initDatabase() {
    // Initialize WebsimSocket
    room = new WebsimSocket();

    // Update gallery title from config
    galleryTitle.textContent = GALLERY_TITLE;

    // Load initial songs
    loadGallerySongs();

    // Add event listeners for gallery
    galleryRefreshButton.addEventListener('click', loadGallerySongs);
    gallerySortSelect.addEventListener('change', loadGallerySongs);

    // Subscribe to song collection changes
    room.collection('song').subscribe(songs => {
        renderGallerySongs(songs);
    });

    // Initialize detailed view modal if enabled
    if (GALLERY_ENABLE_DETAILED_VIEW) {
        initDetailedView();
    }

    // Subscribe to 'like' collection to track user likes
    room.collection('like').subscribe(() => {
        // When likes change, we don't need to do anything specific
        // as the song collection update will trigger UI refresh
    });
}

// --- Load and Render Gallery Songs ---
function loadGallerySongs() {
    // Use configurable loading text
    galleryContainer.innerHTML = `<div class="gallery-loading">${GALLERY_LOADING_TEXT}</div>`;

    // Get songs from database
    const songs = room.collection('song').getList();
    renderGallerySongs(songs);
}

function renderGallerySongs(songs) {
    // If no songs yet, show message using configurable empty text
    if (!songs || songs.length === 0) {
        galleryContainer.innerHTML = `<div class="gallery-loading">${GALLERY_EMPTY_TEXT}</div>`;
        return;
    }

    // Sort songs based on selected option
    const sortOption = gallerySortSelect.value;
    let sortedSongs = [...songs];

    if (sortOption === 'newest' || (sortOption === '' && GALLERY_SORT_NEWEST_FIRST)) {
        // Already sorted newest first by default (getList returns newest first)
    } else if (sortOption === 'oldest') {
        sortedSongs.reverse();
    } else if (sortOption === 'most-liked') {
        sortedSongs.sort((a, b) => (b.likes || 0) - (a.likes || 0));
    }

    // Limit number of displayed songs
    sortedSongs = sortedSongs.slice(0, GALLERY_MAX_DISPLAY);

    // Clear container
    galleryContainer.innerHTML = '';

    // Get all likes by current user for checking
    const userLikes = room.collection('like').getList();

    // Render each song card
    sortedSongs.forEach(song => {
        const songCard = document.createElement('div');
        songCard.className = 'song-card';

        // Create song title
        const title = document.createElement('div');
        title.className = 'song-card-title';
        title.textContent = song.title || 'Untitled Song';

        // Create song info
        const info = document.createElement('div');
        info.className = 'song-card-info';
        info.textContent = `Created by ${song.username || 'Anonymous'} on ${new Date(song.created_at).toLocaleDateString()}`;

        // Create tags container
        const tagsContainer = document.createElement('div');
        tagsContainer.className = 'song-card-tags';

        // Add tags
        if (song.tags && song.tags.length > 0) {
            song.tags.forEach(tag => {
                const tagSpan = document.createElement('span');
                tagSpan.className = 'song-card-tag';
                tagSpan.textContent = tag;
                tagsContainer.appendChild(tagSpan);
            });
        }

        // Create audio player
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = song.audio_url;

        // Create controls container
        const controls = document.createElement('div');
        controls.className = 'song-card-controls';

        // Check if user has already liked this song
        const hasUserLiked = userLikes.some(like => like.song_id === song.id);

        // Create like button if enabled
        if (GALLERY_ENABLE_LIKES) {
            const likeButton = document.createElement('div');
            likeButton.className = `song-card-like ${hasUserLiked ? 'liked' : ''}`;
            likeButton.innerHTML = `<span class="like-icon">♥</span> <span class="like-count">${song.likes || 0}</span>`;

            likeButton.addEventListener('click', async (e) => {
                e.stopPropagation(); // Prevent card click event from firing

                // Check if one-like-per-user is enabled and user already liked this song
                if (GALLERY_LIKES_ONCE_PER_USER && hasUserLiked) {
                    console.log('User already liked this song');
                    return; // Don't allow multiple likes from same user
                }

                // Only allow liking if not already liked
                if (!hasUserLiked) {
                    // Add like
                    await room.collection('like').create({
                        song_id: song.id
                    });

                    // Update song with new like count
                    const newLikeCount = (song.likes || 0) + 1;
                    await room.collection('song').update(song.id, {
                        likes: newLikeCount
                    });

                    // Update UI immediately
                    likeButton.classList.add('liked');
                    likeButton.querySelector('.like-count').textContent = newLikeCount;
                }
            });

            controls.appendChild(likeButton);
        }

        // Add all elements to card
        songCard.appendChild(title);
        songCard.appendChild(info);
        songCard.appendChild(tagsContainer);
        songCard.appendChild(audio);
        songCard.appendChild(controls);

        // Add click handler for detailed view
        if (GALLERY_ENABLE_DETAILED_VIEW) {
            songCard.addEventListener('click', () => {
                showSongDetails(song);
            });
        }

        // Add card to container
        galleryContainer.appendChild(songCard);
    });
}

// Function to save a song to the database
async function saveSongToDatabase(songData) {
    try {
        // Create new song record
        const song = await room.collection('song').create({
            title: songData.title || `Song ${Math.floor(Math.random() * 1000)}`,
            audio_url: songData.audio_url,
            tags: songData.tags || [],
            prompt: songData.prompt || '',
            lyrics: songData.lyrics || '',
            likes: 0,
            task_id: songData.task_id,
            status_history: songData.status_history || [],
            prompt_data: songData.prompt_data || {}
            // username is automatically added by websim
        });

        console.log('Saved song to database:', song);
        return song;
    } catch (error) {
        console.error('Error saving song to database:', error);
        return null;
    }
}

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
        switch (data.requestType) {
            case 'generate': outputElement = generateResponseOutput; break;
            case 'extend': outputElement = extendResponseOutput; break;
            case 'inpaint': outputElement = inpaintResponseOutput; break;
            default: console.warn("Unknown task type in response:", data.requestType); return;
        }
        displayResponse(outputElement, data.response);
        // If a task_id is returned, populate status form and potentially trigger status check
        if (data.response && data.response.task_id) {
            // Store task data for later use when saving songs
            storeTaskData(data.response.task_id, data.requestType, data.originalPayload || {}); // Need originalPayload

            statusTaskIdInput.value = data.response.task_id;
            // Automatically request status updates for this new task if enabled
            if (AUTO_SUBSCRIBE_STATUS) {
                requestStatusUpdates(data.response.task_id);
            }
        }
    });

    socket.on('status_update', (data) => {
        console.log('Received status_update:', data);
        // Only update if the status tab is active or if the task ID matches the one being viewed
        const currentTaskIdInForm = statusTaskIdInput.value;
        if (data.taskId === currentTaskIdInForm) {
            displayResponse(statusResponseOutput, data.statusData); // Display full status object
            updateStatusDisplay(data.statusData); // Update the history/links part
        } else {
            console.log(`Status update for ${data.taskId} ignored, currently viewing ${currentTaskIdInForm}`);
        }

        // Store status update in task data if enabled
        if (STORE_STATUS_HISTORY && data.taskId) {
            storeStatusUpdate(data.taskId, data.statusData);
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
    });
}

// Store task data to reference later when saving songs
const taskData = {};

// Function to store task data when a task is submitted
function storeTaskData(taskId, type, payload) {
    if (!ENABLE_TASK_STORAGE) return;

    // Create a copy of the prompt data fields specified in config
    const promptData = {};
    if (STORE_PROMPT_DATA && payload) { // Check if payload exists
        for (const field of PROMPT_DATA_FIELDS) {
            if (payload[field] !== undefined) {
                promptData[field] = payload[field];
            }
        }
    }

    // Safely access payload properties with fallbacks
    taskData[taskId] = {
        type,
        tags: payload?.tags || DEFAULT_TAGS, // Use optional chaining
        prompt: payload?.prompt || '',
        lyrics: payload?.lyrics || '',
        status_history: [], // Initialize empty status history
        prompt_data: promptData // Store prompt data
    };

    // Limit storage size by removing oldest entries if needed
    const taskIds = Object.keys(taskData);
    if (taskIds.length > MAX_TASK_STORAGE) {
        const oldestTaskId = taskIds[0];
        delete taskData[oldestTaskId];
    }
}

// Function to store status updates in task data
function storeStatusUpdate(taskId, statusData) {
    if (!taskData[taskId] || !STORE_STATUS_HISTORY) return;

    // Create a simplified status entry
    const statusEntry = {
        status: statusData.status,
        timestamp: statusData.timestamp || new Date().toISOString(),
        error_message: statusData.error_message || null
    };

    // Add to status history
    if (!taskData[taskId].status_history) {
        taskData[taskId].status_history = [];
    }

    // Avoid duplicates by checking if this status already exists
    // Let's only add if the status *text* has changed to avoid flooding history
    const lastStatus = taskData[taskId].status_history[taskData[taskId].status_history.length - 1];
    if (lastStatus && lastStatus.status === statusEntry.status) {
        // Update timestamp of the last status entry instead of adding new one
        taskData[taskId].status_history[taskData[taskId].status_history.length - 1].timestamp = statusEntry.timestamp;
    } else {
        // Add new entry
        taskData[taskId].status_history.push(statusEntry);

        // Limit size if needed
        if (taskData[taskId].status_history.length > MAX_STATUS_HISTORY) {
            taskData[taskId].status_history.shift(); // Remove oldest entry
        }
    }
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
        // Optionally try to reconnect here: setupWebSocket();
        return;
    }

    outputElement.textContent = 'Sending request via WebSocket...';
    console.log(`Emitting '${type}_task':`, { apiKey: "key_hidden", payload }); // Avoid logging key

    // Store the payload locally *before* sending, so we have it for the task_response handler
    // This assumes the backend doesn't echo the payload back in the response.
    // Note: This doesn't handle the base64 data directly to avoid large memory use here,
    // but stores the *parameters* used. The backend would have received the base64.
    // We clone payload to avoid mutation issues if readFileAsBase64 modifies it async
    const payloadToStore = {...payload};
    if (payloadToStore.audio_base64) {
        payloadToStore.audio_base64 = "omitted_for_storage"; // Don't store large base64
    }

    // Send the request type, API key, and payload
    socket.emit('submit_task', {
        type: type,
        apiKey: apiKey, // Send the key here
        payload: payload,
        // Include the original non-base64 payload for storing metadata on response
        originalPayloadForStorage: payloadToStore // Send the storable version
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

// --- Update status display function to save songs to database when completed ---
function updateStatusDisplay(data) {
    // Don't clear here, append or manage history intelligently if needed
    // statusUpdatesDiv.innerHTML = ''; // Let's append new statuses instead
    songLinksDiv.innerHTML = ''; // Clear old links

    // Use the status history from our local taskData if available and enabled,
    // otherwise fall back to the data received in the update.
    const taskId = data.task_id || statusTaskIdInput.value; // Ensure we have task ID
    const localHistory = (STORE_STATUS_HISTORY && taskData[taskId]?.status_history) ? taskData[taskId].status_history : null;
    const statusHistory = localHistory || data.status_history || [{ status: data.status, timestamp: new Date().toISOString() }]; // Use history if available


    // Clear existing content before redrawing history
    statusUpdatesDiv.innerHTML = '';

    statusHistory.slice().reverse().forEach(update => { // Show latest first
        const p = document.createElement('p');
        p.classList.add(`status-${update.status.replace(/ /g, '_')}`); // Replace spaces for CSS class names
        const timestamp = new Date(update.timestamp).toLocaleString();
        p.textContent = `${timestamp}: ${update.status}`;
        if (update.status === 'FAILURE' && update.error_message) {
             p.textContent += ` - ${update.error_message}`;
        }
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

            // Save the song to the database only if it hasn't been saved yet for this task ID
            // We check if a song with this task ID already exists in the gallery
            const existingSong = room.collection('song').getList().find(song => song.task_id === taskId && song.audio_url === url);
            if (!existingSong) {
                 const task = taskData[taskId] || {};
                 saveSongToDatabase({
                     title: `Song from ${new Date().toLocaleDateString()}`, // Consider using tags/prompt for title
                     audio_url: url,
                     tags: task.tags || DEFAULT_TAGS,
                     prompt: task.prompt || '',
                     lyrics: task.lyrics || '',
                     task_id: taskId,
                     status_history: task.status_history || [], // Pass stored history
                     prompt_data: task.prompt_data || {} // Pass stored prompt data
                 });
            } else {
                console.log(`Song with Task ID ${taskId} and URL ${url} already exists in gallery. Skipping save.`);
            }
        });
    } else if (data.status === 'FAILURE') {
        // Optionally display failure message more prominently if not already last in history
        const lastStatusElement = statusUpdatesDiv.querySelector('p:first-child');
        if (lastStatusElement && !lastStatusElement.classList.contains('status-FAILURE')) {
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

    // Get form input values
    const tags = parseTags(document.getElementById('generate-tags').value);
    const lyrics = document.getElementById('generate-lyrics').value || null;
    const prompt = document.getElementById('generate-prompt').value || null;
    const instrumental = document.getElementById('generate-instrumental').checked;

    /* @tweakable The priority order for which parameters to keep when all three are provided */
    const paramPriority = ["lyrics", "prompt", "tags"];

    // Create payload object
    const payload = {
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('generate-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('generate-seed').value) || null,
        webhook_url: document.getElementById('generate-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('generate-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('generate-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('generate-output-bit-rate').value) || null
    };

    // Decide which parameters to include based on priority
    // Sonauto API doesn't allow all three: tags, lyrics, and prompt
    let paramsCount = 0;
    for (const param of paramPriority) {
        if (param === "tags" && tags && tags.length > 0 && paramsCount < 2) {
            payload.tags = tags;
            paramsCount++;
        } else if (param === "lyrics" && lyrics && paramsCount < 2) {
            payload.lyrics = lyrics;
            paramsCount++;
        } else if (param === "prompt" && prompt && paramsCount < 2) {
            payload.prompt = prompt;
            paramsCount++;
        }

         if (paramsCount >= 2) break; // Stop after reaching max params
    }

    // Remove null/empty values only for optional fields
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            // Only delete if explicitly null/empty AND optional according to API docs
            if (['seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
                 delete payload[key];
            }
             // Special handling for lyrics/prompt/tags based on priority logic above
             if (key === 'lyrics' && !payload.lyrics) delete payload.lyrics;
             if (key === 'prompt' && !payload.prompt) delete payload.prompt;
             if (key === 'tags' && (!payload.tags || payload.tags.length === 0)) delete payload.tags;
        }
    });

    // Ensure at least one of tags, lyrics, or prompt is present
    if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
        // Only alert if it's *not* an instrumental request
        if (!payload.instrumental) {
             alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental generation.");
             return; // Stop submission
        }
    }

    // Display which parameters were used (more concisely)
    // generateResponseOutput.textContent = `Sending request...`;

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

    // Get form input values
    const tags = parseTags(document.getElementById('extend-tags').value);
    const lyrics = document.getElementById('extend-lyrics').value || null;
    const prompt = document.getElementById('extend-prompt').value || null;
    const instrumental = document.getElementById('extend-instrumental').checked;

    /* @tweakable The priority order for which parameters to keep when all three are provided (extend) */
    const paramPriority = ["lyrics", "prompt", "tags"];

    // Create base payload 
    const payload = {
        ...audioData, // Add audio_url or audio_base64
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('extend-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('extend-seed').value) || null,
        webhook_url: document.getElementById('extend-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('extend-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('extend-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('extend-output-bit-rate').value) || null,
        side: document.getElementById('extend-side').value,
        extend_duration: parseFloat(document.getElementById('extend-duration').value) || null, // API requires float
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) || 0.0 // Defaults to 0.0 if not provided or invalid
    };

    // Decide which parameters to include based on priority
    let paramsCount = 0;
    for (const param of paramPriority) {
         if (param === "tags" && tags && tags.length > 0 && paramsCount < 2) {
             payload.tags = tags;
             paramsCount++;
         } else if (param === "lyrics" && lyrics && paramsCount < 2) {
             payload.lyrics = lyrics;
             paramsCount++;
         } else if (param === "prompt" && prompt && paramsCount < 2) {
             payload.prompt = prompt;
             paramsCount++;
         }
         if (paramsCount >= 2) break;
    }

    // Validation for extend_duration
    if (payload.extend_duration === null) { alert("Please specify the Extend Duration."); return; }
    if (payload.extend_duration < 0 || payload.extend_duration > 85.0) { alert("Extend Duration must be between 0 and 85.0 seconds."); return; }

     // Remove null/empty optional values
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            if (['seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
                 delete payload[key];
            }
             if (key === 'lyrics' && !payload.lyrics) delete payload.lyrics;
             if (key === 'prompt' && !payload.prompt) delete payload.prompt;
             if (key === 'tags' && (!payload.tags || payload.tags.length === 0)) delete payload.tags;
        }
         // Crop duration defaults to 0.0, don't delete if empty, but ensure it's a number
        if (key === 'crop_duration' && (payload[key] === null || payload[key] === '')) {
             payload.crop_duration = 0.0;
        }
    });


    if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
        if (!payload.instrumental) {
            alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental extension."); return;
        }
    }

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

    // Get form input values for tags and prompt
    const tags = parseTags(document.getElementById('inpaint-tags').value);
    const prompt = document.getElementById('inpaint-prompt').value || null;
    const instrumental = document.getElementById('inpaint-instrumental').checked;

    /* @tweakable The priority order for which parameters to keep when all three are provided (inpaint) - Note: Lyrics is always required */
    const paramPriorityInpaint = ["prompt", "tags"]; // Only choose between prompt and tags

    // Create base payload 
    const payload = {
        ...audioData,
        lyrics: lyrics, // Required for inpainting
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('inpaint-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('inpaint-seed').value) || null,
        webhook_url: document.getElementById('inpaint-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('inpaint-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('inpaint-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('inpaint-output-bit-rate').value) || null,
        sections: [[start, end]], // API expects array of arrays
        selection_crop: document.getElementById('inpaint-selection-crop').checked
    };

     // Decide between prompt and tags based on priority
    for (const param of paramPriorityInpaint) {
         if (param === "tags" && tags && tags.length > 0) {
             payload.tags = tags;
             break; // Only allow one of prompt or tags alongside lyrics
         } else if (param === "prompt" && prompt) {
             payload.prompt = prompt;
             break; // Only allow one of prompt or tags alongside lyrics
         }
    }


    // Remove null/empty optional values
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            if (['seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
                 delete payload[key];
            }
             if (key === 'prompt' && !payload.prompt) delete payload.prompt;
             if (key === 'tags' && (!payload.tags || payload.tags.length === 0)) delete payload.tags;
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

// --- Download Backend ---
// Update backend code to include the original payload for storage in the 'submit_task' handler
downloadBackendButton.addEventListener('click', async () => {
    const zip = new JSZip();

    // Add Python backend file (app.py) - UPDATED FOR SOCKETIO AND PAYLOAD STORAGE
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
import copy # To copy payload for storage

# Increase payload size limit for Engine.IO (Socket.IO's transport layer)
Payload.max_decode_packets = 500 # Allow larger base64 uploads

app = Flask(__name__)
CORS(app) # Allow requests from frontend domain for HTTP (download button)
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading', max_http_buffer_size=50 * 1024 * 1024) # Allow all origins for WebSocket, increase buffer size for base64

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

# --- Configuration ---
SONAUTO_API_BASE = "https://api.sonauto.ai/v1"
# Read poll interval from environment or use default from config.js (5 seconds)
STATUS_POLL_INTERVAL_SECONDS = float(os.environ.get('STATUS_POLL_INTERVAL', 5000)) / 1000.0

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
            # Avoid logging full payload, especially base64
            log_payload = {k: v for k, v in payload.items() if k != 'audio_base64'}
            if 'audio_base64' in payload: log_payload['audio_base64'] = '<omitted>'
            logging.debug(f"Payload: {log_payload}")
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
            except ValueError: # If response is not JSON
                 error_detail = e.response.text if e.response.text else "Non-JSON error response"

            # Try to parse FastAPI validation errors specifically if detail is a list
            if isinstance(error_detail, list):
                try:
                    first_error = error_detail[0] if error_detail else {}
                    loc = first_error.get('loc', ['unknown'])
                    field = loc[1] if len(loc) > 1 else loc[0]
                    msg = first_error.get('msg', 'Validation error')
                    error_detail = f"{field}: {msg}"
                except Exception as parse_err:
                    logging.warning(f"Could not parse FastAPI error detail list: {parse_err}")
                    error_detail = str(error_detail) # Fallback to string representation
            elif isinstance(error_detail, dict): # Handle simple dict errors too
                 error_detail = error_detail.get('error', str(error_detail))


        return {"error": "Sonauto API error", "detail": error_detail}, status_code

    except Exception as e:
        logging.exception(f"Unexpected error during Sonauto API call ({url}).")
        return {"error": "Internal server error"}, 500

# --- Status Polling Background Task ---
def poll_status_task(sid, api_key, task_id):
    """Polls Sonauto status for a task_id and emits updates to the client."""
    logging.info(f"[SID: {sid}] Starting status polling for task: {task_id}")
    last_status_text = None # Store only the status string for change detection
    consecutive_errors = 0
    max_errors = 5 # Stop polling after this many consecutive errors

    while True:
        # Check if this task should still be polled for this client
        with poll_lock:
            client_polls = active_status_polls.get(sid)
            if not client_polls or task_id not in client_polls:
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (client disconnected or requested stop).")
                break # Exit the loop if polling was cancelled

            # Check if the thread object itself is marked for stop (another way to signal stop)
            current_thread = threading.current_thread()
            if getattr(current_thread, "should_stop", False):
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (thread marked to stop).")
                break

        status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)

        # Ensure status_data is a dictionary even on error
        if not isinstance(status_data, dict):
             status_data = {"error": "Invalid response format from API", "detail": str(status_data)}
             status_code = 500 # Internal server error essentially

        if status_code >= 400:
            logging.error(f"[SID: {sid}] Error fetching status for task {task_id}: {status_code} - {status_data.get('detail', status_data.get('error', 'Unknown error'))}")
            consecutive_errors += 1
            # Emit error to client
            socketio.emit('api_error', {
                'message': f"Failed to fetch status for task {task_id}",
                'detail': status_data.get('detail', status_data.get('error')),
                'requestType': 'status',
                'context': 'status_polling',
                'taskId': task_id
            }, to=sid)
            if consecutive_errors >= max_errors:
                logging.warning(f"[SID: {sid}] Stopping polling for task {task_id} due to {max_errors} consecutive errors.")
                break # Stop polling after too many errors
            time.sleep(STATUS_POLL_INTERVAL_SECONDS * (consecutive_errors + 1)) # Exponential backoff (simple version)
            continue # Try again after delay

        # Reset error count on success
        consecutive_errors = 0

        current_status_text = status_data.get('status')
        # Add timestamp to status data if missing (useful for frontend history)
        if 'timestamp' not in status_data:
             status_data['timestamp'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())

        logging.info(f"[SID: {sid}] Status for task {task_id}: {current_status_text}")

        # Emit update always to ensure frontend gets latest full data
        # Frontend can decide how to handle display (e.g., only update history if text changed)
        socketio.emit('status_update', {
            'taskId': task_id,
            'statusData': status_data # Send the full dictionary
        }, to=sid)
        last_status_text = current_status_text

        # Stop polling if task is finished (SUCCESS or FAILURE)
        if current_status_text in ['SUCCESS', 'FAILURE']:
            logging.info(f"[SID: {sid}] Task {task_id} reached final state: {current_status_text}. Stopping polling.")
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
    # emit('message', {'data': 'Connected to backend proxy!', 'sid': sid}) # Optional: Send confirmation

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
    # Get the payload copy meant for storage (without base64)
    original_payload_for_storage = data.get('originalPayloadForStorage', {})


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
        task_id = response_data.get('task_id')
        logging.info(f"[SID: {sid}] Task submission successful for type {task_type}. Task ID: {task_id}")
        emit('task_response', {
            'requestType': task_type,
            'response': response_data,
             // Include the original payload (without base64) for frontend storage
            'originalPayload': original_payload_for_storage
        }, to=sid)
        # Automatically start status polling if task_id received
        if task_id:
            # Pass api_key with Bearer prefix
            handle_get_status({'apiKey': api_key, 'taskId': task_id}, sid_override=sid) # Start polling
    else:
        logging.error(f"[SID: {sid}] Task submission failed for type {task_type}. Status: {status_code}, Response: {response_data}")
        emit('api_error', {
            'message': f"API call failed for {task_type}",
            'detail': response_data.get('detail', response_data.get('error', 'Unknown error')),
            'statusCode': status_code,
            'requestType': task_type
        }, to=sid)


@socketio.on('get_status')
def handle_get_status(data, sid_override=None):
    """Handles status check requests and starts polling."""
    sid = sid_override or flask_request.sid # Use override if called internally
    task_id = data.get('taskId')
    api_key = data.get('apiKey') # Expect potentially with Bearer prefix if called internally

    logging.info(f"[SID: {sid}] Received 'get_status' request for task: {task_id}")

    if not api_key or not task_id:
        logging.warning(f"[SID: {sid}] Invalid 'get_status' data received.")
        emit('api_error', {'message': 'Invalid status request data (missing key or task ID).', 'requestType': 'status'}, to=sid)
        return

    # Add Bearer prefix if missing (only if called directly by client)
    if not sid_override and not api_key.startswith('Bearer '):
        api_key = f'Bearer {api_key}'

    # Stop any previous polling for the same task *for this client*
    stop_polling_for_task(sid, task_id)

    // Check if polling is already active for this task/client (shouldn't be due to stop above, but safety check)
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            logging.info(f"[SID: {sid}] Polling already active for task {task_id}. No action needed.")
            return // Already polling

    // Start a new polling thread
    logging.info(f"[SID: {sid}] Initiating new polling thread for task: {task_id}")
    poll_thread = threading.Thread(target=poll_status_task, args=(sid, api_key, task_id), daemon=True)

    // Store the thread object
    with poll_lock:
        if sid not in active_status_polls:
            active_status_polls[sid] = {}
        active_status_polls[sid][task_id] = poll_thread

    poll_thread.start()
    logging.info(f"[SID: {sid}] Polling thread started for task: {task_id}")
    // Initial status is fetched by the thread itself


// --- Simple HTTP Route for Health Check / Info ---
@app.route('/')
def index():
    active_polls_details = {}
    with poll_lock:
        for sid, tasks in active_status_polls.items():
             active_polls_details[sid] = list(tasks.keys())

    return jsonify({
        "message": "Sonauto Backend Proxy Running (WebSocket Ready)",
        "status_polling_interval_seconds": STATUS_POLL_INTERVAL_SECONDS,
        "active_clients": len(active_status_polls),
        "active_polls_total": sum(len(tasks) for tasks in active_status_polls.values()),
        "active_polls_details": active_polls_details // Show which client is polling which task
    })

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    logging.info(f"Starting Flask-SocketIO server on host 0.0.0.0, port {port}")
    // Use socketio.run to handle both HTTP and WebSocket traffic
    socketio.run(app, host='0.0.0.0', port=port, debug=False, use_reloader=False, log_output=True) // Set log_output for socketio logs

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
*   Includes a simple HTTP endpoint \`/\` for health checks and active poll info.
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

You should see log output indicating the server has started.

## Frontend Configuration

1.  Make sure the frontend code (HTML/CSS/JS) is served (e.g., using a simple HTTP server, or just opening \`index.html\` might work depending on browser security settings).
2.  In the \`config.js\` file of the frontend, ensure the \`WEBSOCKET_URL\` points to your running backend server (including the correct protocol \`ws://\` or \`wss://\` if using SSL). The default is usually \`ws://127.0.0.1:5000\`.
    \`\`\`javascript
    /* @tweakable WebSocket URL for real-time communication */
    export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Or your server's address
    \`\`\`
3.  The \`API_BASE_URL\` in \`config.js\` is now less critical for API calls but might still be used for things like the initial download button or if you add other standard HTTP endpoints later.
4.  Open the frontend \`index.html\` in your browser. Enter your Sonauto API key in the Authentication section.
5.  Use the forms to make requests. The requests will be sent via WebSocket to your local Python server, which will then call the Sonauto API using your key and push status updates back. Check the backend server logs and browser console for status information.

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

// --- Initial Setup ---
// Activate the first tab by default
if (tabButtons.length > 0) {
    tabButtons[0].classList.add('active');
}
if (tabContents.length > 0) {
    tabContents[0].classList.add('active');
}

// Configure attribution link based on config.js values
function configureAttributionLink() {
    const attributionLink = document.getElementById('attribution-link');
    if (attributionLink) {
        // Clear any existing content
        attributionLink.innerHTML = '';

        // Create and add logo image
        const logoImg = document.createElement('img');
        logoImg.src = '/sonauto.png';
        logoImg.alt = 'Sonauto Logo';
        logoImg.style.width = `${ATTRIBUTION_LOGO_WIDTH}px`; // Set width
        logoImg.style.height = 'auto'; // Maintain aspect ratio
        logoImg.style.verticalAlign = 'middle'; // Align logo nicely with text
        logoImg.style.marginRight = `${ATTRIBUTION_LOGO_MARGIN}px`; // Space between logo and text
        attributionLink.appendChild(logoImg);

        // Add text
        const textSpan = document.createElement('span');
        textSpan.textContent = ATTRIBUTION_TEXT;
        textSpan.style.verticalAlign = 'middle'; // Align text nicely with logo
        attributionLink.appendChild(textSpan);

        // Apply styles from config
        attributionLink.style.backgroundColor = ATTRIBUTION_BACKGROUND_COLOR;
        attributionLink.style.color = ATTRIBUTION_TEXT_COLOR;
        attributionLink.style.fontSize = `${ATTRIBUTION_FONT_SIZE}px`;
        attributionLink.style.padding = ATTRIBUTION_PADDING;
        attributionLink.style.borderRadius = `${ATTRIBUTION_BORDER_RADIUS}px`;
        attributionLink.style.border = `${ATTRIBUTION_BORDER_WIDTH}px solid ${ATTRIBUTION_BORDER_COLOR}`;

        // Set position (top-right instead of bottom-right)
        attributionLink.style.top = `${ATTRIBUTION_TOP_POSITION}px`;
        attributionLink.style.right = `${ATTRIBUTION_RIGHT_POSITION}px`;
        attributionLink.style.bottom = 'auto'; // Clear bottom position if set
        attributionLink.style.position = 'fixed'; // Ensure it stays in position
        attributionLink.style.zIndex = '1000'; // Keep on top
        attributionLink.style.textDecoration = 'none'; // Remove underline
        attributionLink.style.display = 'inline-flex'; // Use flex to align items
        attributionLink.style.alignItems = 'center'; // Center items vertically

        // Adjust padding to account for the absolute positioned logo inside (if that was the old way)
        // Since logo is now inline-flex, padding might need adjustment in config.js if it looks wrong
        // Example: ATTRIBUTION_PADDING = "8px 15px"; might be sufficient now.
        // Keeping original padding for now.

    }
}

// Initialize WebSocket connection and database on load
setupWebSocket();
initDatabase();
configureAttributionLink();