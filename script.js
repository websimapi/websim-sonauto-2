import { API_BASE_URL, DEFAULT_PROMPT_STRENGTH, WEBSOCKET_URL, STATUS_POLL_INTERVAL, DEFAULT_NUM_SONGS, DEFAULT_OUTPUT_FORMAT, GALLERY_TITLE, GALLERY_MAX_DISPLAY, GALLERY_SORT_NEWEST_FIRST, GALLERY_ENABLE_LIKES, GALLERY_LIKES_ONCE_PER_USER, GALLERY_ENABLE_DETAILED_VIEW, DETAILED_VIEW_HEIGHT, DETAILED_VIEW_WIDTH, ATTRIBUTION_TEXT, ATTRIBUTION_BACKGROUND_COLOR, ATTRIBUTION_TEXT_COLOR, ATTRIBUTION_FONT_SIZE, ATTRIBUTION_PADDING, ATTRIBUTION_BORDER_RADIUS, AUTO_SUBSCRIBE_STATUS, STORE_STATUS_HISTORY, MAX_STATUS_HISTORY, STORE_PROMPT_DATA, PROMPT_DATA_FIELDS, ENABLE_TASK_STORAGE, MAX_TASK_STORAGE, DEFAULT_TAGS } from './config.js';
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
        <span>Created by ${song.username} on ${new Date(song.created_at).toLocaleDateString()}</span>
        <span>${song.likes || 0} ${song.likes === 1 ? 'like' : 'likes'}</span>
    `;
    
    header.appendChild(title);
    header.appendChild(meta);
    
    // Create audio player
    const audio = document.createElement('audio');
    audio.className = 'song-details-audio';
    audio.controls = true;
    audio.src = song.audio_url;
    
    const SHOW_PROMPT_SECTION = true;
    
    // Create prompt section if exists
    let promptSection = '';
    if (SHOW_PROMPT_SECTION && song.prompt && song.prompt.trim()) {
        promptSection = `
            <div class="song-details-section">
                <h3>Prompt</h3>
                <div class="song-details-prompt">${song.prompt}</div>
            </div>
        `;
    }
    
    const SHOW_TAGS_SECTION = true;
    
    // Create tags section
    let tagsHtml = '';
    if (SHOW_TAGS_SECTION && song.tags && song.tags.length > 0) {
        tagsHtml = '<div class="song-details-tags">';
        song.tags.forEach(tag => {
            tagsHtml += `<span class="song-details-tag">${tag}</span>`;
        });
        tagsHtml += '</div>';
    }
    
    const SHOW_LYRICS_SECTION = true;
    
    // Create lyrics section if exists
    let lyricsSection = '';
    if (SHOW_LYRICS_SECTION && song.lyrics && song.lyrics.trim()) {
        lyricsSection = `
            <div class="song-details-section">
                <h3>Lyrics</h3>
                <div class="song-details-lyrics">${song.lyrics.replace(/\n/g, '<br>')}</div>
            </div>
        `;
    }
    
    const SHOW_STATUS_HISTORY = true;
    const MAX_DISPLAYED_STATUS_HISTORY = 15;
    
    // Create status history section if exists
    let statusHistorySection = '';
    if (SHOW_STATUS_HISTORY && song.status_history && song.status_history.length > 0) {
        const displayedHistory = song.status_history.slice(-MAX_DISPLAYED_STATUS_HISTORY);
        
        let statusHtml = '<div class="song-details-status-history">';
        displayedHistory.forEach(status => {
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
    
    const SHOW_PROMPT_DATA = true;
    const PROMPT_DATA_INDENT = 2;
    
    // Create prompt data section if exists
    let promptDataSection = '';
    if (SHOW_PROMPT_DATA && song.prompt_data && Object.keys(song.prompt_data).length > 0) {
        const formattedJson = JSON.stringify(song.prompt_data, null, PROMPT_DATA_INDENT);
        
        promptDataSection = `
            <div class="song-details-section">
                <h3>Generation Parameters</h3>
                <pre class="song-details-prompt-data">${formattedJson}</pre>
            </div>
        `;
    }
    
    const SHOW_TASK_ID = true;
    
    // Create task ID section if enabled
    let taskIdSection = '';
    if (SHOW_TASK_ID) {
        taskIdSection = `
            <div class="song-details-section">
                <h3>Task ID</h3>
                <code>${song.task_id || 'Not available'}</code>
            </div>
        `;
    }
    
    container.innerHTML = `
        ${header.outerHTML}
        ${audio.outerHTML}
        ${promptSection}
        ${SHOW_TAGS_SECTION ? `<div class="song-details-section">
            <h3>Tags</h3>
            ${tagsHtml}
        </div>` : ''}
        ${lyricsSection}
        ${statusHistorySection}
        ${promptDataSection}
        ${taskIdSection}
    `;
    
    modal.classList.add('active');
}

// --- Initialize Database Connection ---
function initDatabase() {
    room = new WebsimSocket();
    
    galleryTitle.textContent = GALLERY_TITLE;
    
    loadGallerySongs();
    
    galleryRefreshButton.addEventListener('click', loadGallerySongs);
    gallerySortSelect.addEventListener('change', loadGallerySongs);
    
    room.collection('song').subscribe(songs => {
        renderGallerySongs(songs);
    });
    
    if (GALLERY_ENABLE_DETAILED_VIEW) {
        initDetailedView();
    }
    
    room.collection('like').subscribe(() => {
        // When likes change, we don't need to do anything specific
    });
}

// --- Load and Render Gallery Songs ---
function loadGallerySongs() {
    galleryContainer.innerHTML = '<div class="gallery-loading">Loading songs from database...</div>';
    
    const songs = room.collection('song').getList();
    renderGallerySongs(songs);
}

function renderGallerySongs(songs) {
    if (!songs || songs.length === 0) {
        galleryContainer.innerHTML = '<div class="gallery-loading">No songs in the gallery yet. Generate a song to be the first!</div>';
        return;
    }
    
    const sortOption = gallerySortSelect.value;
    let sortedSongs = [...songs];
    
    if (sortOption === 'newest' || (sortOption === '' && GALLERY_SORT_NEWEST_FIRST)) {
    } else if (sortOption === 'oldest') {
        sortedSongs.reverse();
    } else if (sortOption === 'most-liked') {
        sortedSongs.sort((a, b) => (b.likes || 0) - (a.likes || 0));
    }
    
    sortedSongs = sortedSongs.slice(0, GALLERY_MAX_DISPLAY);
    
    galleryContainer.innerHTML = '';
    
    const userLikes = room.collection('like').getList();
    
    sortedSongs.forEach(song => {
        const songCard = document.createElement('div');
        songCard.className = 'song-card';
        
        const title = document.createElement('div');
        title.className = 'song-card-title';
        title.textContent = song.title || 'Untitled Song';
        
        const info = document.createElement('div');
        info.className = 'song-card-info';
        info.textContent = `Created by ${song.username} on ${new Date(song.created_at).toLocaleDateString()}`;
        
        const tagsContainer = document.createElement('div');
        tagsContainer.className = 'song-card-tags';
        
        if (song.tags && song.tags.length > 0) {
            song.tags.forEach(tag => {
                const tagSpan = document.createElement('span');
                tagSpan.className = 'song-card-tag';
                tagSpan.textContent = tag;
                tagsContainer.appendChild(tagSpan);
            });
        }
        
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = song.audio_url;
        
        const controls = document.createElement('div');
        controls.className = 'song-card-controls';
        
        const hasUserLiked = userLikes.some(like => like.song_id === song.id);
        
        if (GALLERY_ENABLE_LIKES) {
            const likeButton = document.createElement('div');
            likeButton.className = `song-card-like ${hasUserLiked ? 'liked' : ''}`;
            likeButton.innerHTML = `<span class="like-icon">♥</span> <span class="like-count">${song.likes || 0}</span>`;
            
            likeButton.addEventListener('click', async (e) => {
                e.stopPropagation(); 
                
                if (GALLERY_LIKES_ONCE_PER_USER && hasUserLiked) {
                    console.log('User already liked this song');
                    return; 
                }
                
                if (!hasUserLiked) {
                    await room.collection('like').create({
                        song_id: song.id
                    });
                    
                    const newLikeCount = (song.likes || 0) + 1;
                    await room.collection('song').update(song.id, {
                        likes: newLikeCount
                    });
                    
                    likeButton.classList.add('liked');
                    likeButton.querySelector('.like-count').textContent = newLikeCount;
                }
            });
            
            controls.appendChild(likeButton);
        }
        
        songCard.appendChild(title);
        songCard.appendChild(info);
        songCard.appendChild(tagsContainer);
        songCard.appendChild(audio);
        songCard.appendChild(controls);
        
        if (GALLERY_ENABLE_DETAILED_VIEW) {
            songCard.addEventListener('click', () => {
                showSongDetails(song);
            });
        }
        
        galleryContainer.appendChild(songCard);
    });
}

// Function to save a song to the database
async function saveSongToDatabase(songData) {
    try {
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
        displayError(generateResponseOutput, { message: `WebSocket connection failed: ${error.message}. Ensure the backend proxy is running and accessible at ${WEBSOCKET_URL}. Check browser console for details.`});
    });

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
        
        if (data.response && data.response.task_id) {
            statusTaskIdInput.value = data.response.task_id;
            if (AUTO_SUBSCRIBE_STATUS) {
                requestStatusUpdates(data.response.task_id);
            }
        }
    });

    socket.on('status_update', (data) => {
        console.log('Received status_update:', data);
        
        const currentTaskIdInForm = statusTaskIdInput.value;
        if (data.taskId === currentTaskIdInForm) {
            displayResponse(statusResponseOutput, data.statusData); 
            updateStatusDisplay(data.statusData); 
        } else {
            console.log(`Status update for ${data.taskId} ignored, currently viewing ${currentTaskIdInForm}`);
        }
        
        if (STORE_STATUS_HISTORY && data.taskId) {
            storeStatusUpdate(data.taskId, data.statusData);
        }
    });

    socket.on('api_error', (errorData) => {
        console.error('Received API Error:', errorData);
        let outputElement;
        switch (errorData.requestType) {
            case 'generate': outputElement = generateResponseOutput; break;
            case 'extend': outputElement = extendResponseOutput; break;
            case 'inpaint': outputElement = inpaintResponseOutput; break;
            case 'status': outputElement = statusResponseOutput; break;
            default:
                console.warn("API error for unknown request type:", errorData.requestType, "Displaying in generate tab.");
                outputElement = generateResponseOutput; 
        }
        if (errorData.context === 'status_polling') {
            outputElement = statusResponseOutput; 
            statusUpdatesDiv.innerHTML = '<p style="color: red;">Error fetching status updates.</p>';
        }

        displayError(outputElement, errorData); 
    });
}

const taskData = {};

function storeTaskData(taskId, type, payload) {
    if (!ENABLE_TASK_STORAGE) return;
    
    const promptData = {};
    if (STORE_PROMPT_DATA) {
        for (const field of PROMPT_DATA_FIELDS) {
            if (payload[field] !== undefined) {
                promptData[field] = payload[field];
            }
        }
    }
    
    taskData[taskId] = {
        type,
        tags: payload.tags || DEFAULT_TAGS,
        prompt: payload.prompt || '',
        lyrics: payload.lyrics || '',
        status_history: [], 
        prompt_data: promptData 
    };
    
    const taskIds = Object.keys(taskData);
    if (taskIds.length > MAX_TASK_STORAGE) {
        const oldestTaskId = taskIds[0];
        delete taskData[oldestTaskId];
    }
}

function storeStatusUpdate(taskId, statusData) {
    if (!taskData[taskId] || !STORE_STATUS_HISTORY) return;
    
    const statusEntry = {
        status: statusData.status,
        timestamp: statusData.timestamp || new Date().toISOString(),
        error_message: statusData.error_message || null
    };
    
    if (!taskData[taskId].status_history) {
        taskData[taskId].status_history = [];
    }
    
    const existingIndex = taskData[taskId].status_history.findIndex(s => s.status === statusEntry.status);
    if (existingIndex >= 0) {
        taskData[taskId].status_history[existingIndex] = statusEntry;
    } else {
        taskData[taskId].status_history.push(statusEntry);
        
        if (taskData[taskId].status_history.length > MAX_STATUS_HISTORY) {
            taskData[taskId].status_history.shift(); 
        }
    }
}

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
    console.log(`Emitting '${type}_task':`, { apiKey: "key_hidden", payload }); 

    socket.emit('submit_task', {
        type: type,
        apiKey: apiKey, 
        payload: payload
    });
}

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

    statusResponseOutput.textContent = 'Requesting status updates...';
    statusUpdatesDiv.innerHTML = '';
    songLinksDiv.innerHTML = '';

    console.log(`Emitting 'get_status':`, { taskId });
    socket.emit('get_status', {
        apiKey: apiKey, 
        taskId: taskId
    });
}

function updateStatusDisplay(data) {
    statusUpdatesDiv.innerHTML = ''; 

    const statusHistory = data.status_history || [{ status: data.status, timestamp: new Date().toISOString() }]; 

    statusUpdatesDiv.innerHTML = '';

    statusHistory.slice().reverse().forEach(update => { 
        const p = document.createElement('p');
        p.classList.add(`status-${update.status.replace(/ /g, '_')}`); 
        const timestamp = new Date(update.timestamp).toLocaleString();
        p.textContent = `${timestamp}: ${update.status}`;
        statusUpdatesDiv.appendChild(p); 
    });

    if (data.status === 'SUCCESS' && data.song_paths && data.song_paths.length > 0) {
        data.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download Song ${index + 1}`;
            a.target = '_blank'; 
            a.rel = 'noopener noreferrer';
            songLinksDiv.appendChild(a);
            
            const taskId = data.task_id;
            const task = taskData[taskId] || {};
            
            saveSongToDatabase({
                title: `Song from ${new Date().toLocaleDateString()}`,
                audio_url: url,
                tags: task.tags || DEFAULT_TAGS,
                prompt: task.prompt || '',
                lyrics: task.lyrics || '',  
                task_id: taskId,
                status_history: task.status_history || [],
                prompt_data: task.prompt_data || {}
            });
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

tabButtons.forEach(button => {
    button.addEventListener('click', () => {
        const targetId = button.dataset.target;

        tabButtons.forEach(btn => btn.classList.remove('active'));
        tabContents.forEach(content => content.classList.remove('active'));

        button.classList.add('active');
        document.getElementById(targetId).classList.add('active');
    });
});

function handleOutputFormatChange(formatSelectId, bitRateSelectId) {
    const formatSelect = document.getElementById(formatSelectId);
    const bitRateSelect = document.getElementById(bitRateSelectId);
    if (formatSelect && bitRateSelect) {
        formatSelect.addEventListener('change', () => {
            const selectedFormat = formatSelect.value;
            bitRateSelect.disabled = !(selectedFormat === 'mp3' || selectedFormat === 'm4a');
            if (bitRateSelect.disabled) {
                bitRateSelect.value = ''; 
            }
        });
        
        const initialFormat = formatSelect.value;
        bitRateSelect.disabled = !(initialFormat === 'mp3' || initialFormat === 'm4a');
        if (bitRateSelect.disabled) {
            bitRateSelect.value = ''; 
        }
    }
}
handleOutputFormatChange('generate-output-format', 'generate-output-bit-rate');
handleOutputFormatChange('extend-output-format', 'extend-output-bit-rate');
handleOutputFormatChange('inpaint-output-format', 'inpaint-output-bit-rate');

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

generateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const tags = parseTags(document.getElementById('generate-tags').value);
    const lyrics = document.getElementById('generate-lyrics').value || null;
    const prompt = document.getElementById('generate-prompt').value || null;
    const instrumental = document.getElementById('generate-instrumental').checked;
    
    const paramPriority = ["lyrics", "prompt", "tags"];
    
    const payload = {
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('generate-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('generate-seed').value) || null,
        webhook_url: document.getElementById('generate-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('generate-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('generate-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('generate-output-bit-rate').value) || null
    };
    
    let paramsCount = 0;
    for (const param of paramPriority) {
        if (param === "tags" && tags && tags.length > 0) {
            payload.tags = tags;
            paramsCount++;
        } else if (param === "lyrics" && lyrics) {
            payload.lyrics = lyrics;
            paramsCount++;
        } else if (param === "prompt" && prompt) {
            payload.prompt = prompt;
            paramsCount++;
        }
        
        const maxParams = 2;
        if (paramsCount >= maxParams) break;
    }
    
    Object.keys(payload).forEach(key => {
        if (payload[key] === null || payload[key] === '') {
            if (!['lyrics', 'prompt', 'seed', 'webhook_url', 'output_bit_rate'].includes(key)) {
            } else if (payload[key] === null) {
                delete payload[key]; 
            }
        }
    });
    
    if (!payload.tags?.length && !payload.lyrics && !payload.prompt) {
        alert("Please provide at least one of: Tags, Lyrics, or Prompt.");
        return; 
    }

    generateResponseOutput.textContent = `Sending request with parameters: ${Object.keys(payload).filter(k => ['tags', 'lyrics', 'prompt'].includes(k)).join(', ')}...`;
    
    submitTask('generate', payload, generateResponseOutput);
});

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
            extendResponseOutput.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
            extendResponseOutput.textContent = 'Audio file read successfully. Sending request...'; 
        }
    } catch (error) {
        displayError(extendResponseOutput, { message: `Error reading file: ${error.message}` });
        return;
    }

    const tags = parseTags(document.getElementById('extend-tags').value);
    const lyrics = document.getElementById('extend-lyrics').value || null;
    const prompt = document.getElementById('extend-prompt').value || null;
    const instrumental = document.getElementById('extend-instrumental').checked;
    
    const paramPriority = ["lyrics", "prompt", "tags"];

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
        extend_duration: parseFloat(document.getElementById('extend-duration').value) || null, 
        crop_duration: parseFloat(document.getElementById('extend-crop-duration').value) 
    };

    let paramsCount = 0;
    for (const param of paramPriority) {
        if (param === "tags" && tags && tags.length > 0) {
            payload.tags = tags;
            paramsCount++;
        } else if (param === "lyrics" && lyrics) {
            payload.lyrics = lyrics;
            paramsCount++;
        } else if (param === "prompt" && prompt) {
            payload.prompt = prompt;
            paramsCount++;
        }
        
        const maxParams = 2;
        if (paramsCount >= maxParams) break;
    }

    Object.keys(payload).forEach(key => {
        if ((payload[key] === null || payload[key] === '') && !['audio_url', 'audio_base64', 'side', 'extend_duration'].includes(key)) { 
            if (payload[key] === null) delete payload[key];
        }
    });
    if (!payload.instrumental && !payload.tags?.length && !payload.lyrics && !payload.prompt) { alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental extension."); return; }

    submitTask('extend', payload, extendResponseOutput);
});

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
            inpaintResponseOutput.textContent = 'Audio file read successfully. Sending request...'; 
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

    const tags = parseTags(document.getElementById('inpaint-tags').value);
    const prompt = document.getElementById('inpaint-prompt').value || null;
    const instrumental = document.getElementById('inpaint-instrumental').checked;
    
    const paramPriority = ["lyrics", "prompt", "tags"];

    const payload = {
        ...audioData,
        lyrics: lyrics, 
        instrumental: instrumental,
        prompt_strength: parseFloat(document.getElementById('inpaint-prompt-strength').value) || DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(document.getElementById('inpaint-seed').value) || null,
        webhook_url: document.getElementById('inpaint-webhook-url').value || null,
        num_songs: parseInt(document.getElementById('inpaint-num-songs').value) || DEFAULT_NUM_SONGS,
        output_format: document.getElementById('inpaint-output-format').value || DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(document.getElementById('inpaint-output-bit-rate').value) || null,
        sections: [[start, end]], 
        selection_crop: document.getElementById('inpaint-selection-crop').checked
    };

    if (prompt) {
        payload.prompt = prompt;
    } else if (tags && tags.length > 0) {
        payload.tags = tags;
    }

    submitTask('inpaint', payload, inpaintResponseOutput);
});

statusForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const taskId = statusTaskIdInput.value;
    requestStatusUpdates(taskId);
});

downloadBackendButton.addEventListener('click', async () => {
    const zip = new JSZip();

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

Payload.max_decode_packets = 500 

app = Flask(__name__)
CORS(app) 
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading', max_http_buffer_size=50 * 1024 * 1024) 

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

SONAUTO_API_BASE = "https://api.sonauto.ai/v1"
STATUS_POLL_INTERVAL_SECONDS = int(os.environ.get('STATUS_POLL_INTERVAL', 5000)) / 1000.0

active_status_polls = {}
poll_lock = threading.Lock() 

def call_sonauto_api(endpoint, method='POST', api_key=None, payload=None, task_id=None):
    if not api_key:
        return {"error": "API key missing"}, 401

    headers = {"Authorization": api_key}
    url = f"{SONAUTO_API_BASE}{endpoint}"
    if task_id:
        url = f"{SONAUTO_API_BASE}/generations/{task_id}" 

    try:
        logging.info(f"Calling Sonauto API: {method} {url}")
        if method == 'POST':
            headers["Content-Type"] = "application/json"
            response = requests.post(url, json=payload, headers=headers)
        elif method == 'GET':
            response = requests.get(url, headers=headers)
        else:
            return {"error": "Unsupported HTTP method"}, 405

        response.raise_for_status() 
        return response.json(), response.status_code

    except requests.exceptions.RequestException as e:
        logging.error(f"Error calling Sonauto API ({url}): {e}")
        error_detail = "Error connecting to Sonauto API."
        status_code = 503 
        if e.response is not None:
            status_code = e.response.status_code
            try:
                error_detail = e.response.json().get('detail', error_detail)
            except ValueError:
                error_detail = e.response.text
            if isinstance(error_detail, list):
                try:
                    error_detail = "; ".join([f"{d.get('loc', ['unknown'])[1]}: {d.get('msg', 'Validation error')}" for d in error_detail])
                except Exception:
                    error_detail = str(error_detail) 
        return {"error": "Sonauto API error", "detail": error_detail}, status_code

    except Exception as e:
        logging.exception(f"Unexpected error during Sonauto API call ({url}).")
        return {"error": "Internal server error"}, 500

def poll_status_task(sid, api_key, task_id):
    logging.info(f"[SID: {sid}] Starting status polling for task: {task_id}")
    last_status = None
    consecutive_errors = 0
    max_errors = 3 

    while True:
        with poll_lock:
            if sid not in active_status_polls or task_id not in active_status_polls[sid]:
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (client disconnected or requested stop).")
                break 

            current_thread = threading.current_thread()
            if getattr(current_thread, "should_stop", False):
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} (thread marked to stop).")
                break

        status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)

        if status_code >= 400:
            logging.error(f"[SID: {sid}] Error fetching status for task {task_id}: {status_code} - {status_data.get('detail', status_data.get('error', 'Unknown error'))}")
            consecutive_errors += 1
            socketio.emit('api_error', {
                'message': f"Failed to fetch status for task {task_id}",
                'detail': status_data,
                'requestType': 'status',
                'context': 'status_polling',
                'taskId': task_id
            }, to=sid)
            if consecutive_errors >= max_errors:
                logging.warning(f"[SID: {sid}] Stopping polling for task {task_id} due to {max_errors} consecutive errors.")
                break 
            time.sleep(STATUS_POLL_INTERVAL_SECONDS * 2) 
            continue 

        consecutive_errors = 0

        current_status = status_data.get('status')
        logging.info(f"[SID: {sid}] Status for task {task_id}: {current_status}")

        socketio.emit('status_update', {
            'taskId': task_id,
            'statusData': status_data
        }, to=sid)
        last_status = current_status

        if current_status in ['SUCCESS', 'FAILURE']:
            logging.info(f"[SID: {sid}] Task {task_id} reached final state: {current_status}. Stopping polling.")
            break

        time.sleep(STATUS_POLL_INTERVAL_SECONDS)

    stop_polling_for_task(sid, task_id)
    logging.info(f"[SID: {sid}] Polling thread finished for task: {task_id}")
}

def stop_polling_for_task(sid, task_id):
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls[sid]:
            thread_to_stop = active_status_polls[sid].pop(task_id, None)
            if not active_status_polls[sid]: 
                del active_status_polls[sid]
            logging.info(f"[SID: {sid}] Removed task {task_id} from active polls.")
            if thread_to_stop:
                setattr(thread_to_stop, "should_stop", True) 
        }
}

def stop_all_polling_for_client(sid):
    with poll_lock:
        if sid in active_status_polls:
            task_ids = list(active_status_polls[sid].keys())
            logging.info(f"[SID: {sid}] Stopping all ({len(task_ids)}) polling threads for disconnecting client.")
            for task_id in task_ids:
                thread_to_stop = active_status_polls[sid].pop(task_id, None)
                if thread_to_stop:
                    setattr(thread_to_stop, "should_stop", True) 
            del active_status_polls[sid] 
        }
}

@socketio.on('connect')
def handle_connect():
    sid = flask_request.sid
    logging.info(f"Client connected: {sid}")
    emit('message', {'data': 'Connected to backend proxy!', 'sid': sid}) 

@socketio.on('disconnect')
def handle_disconnect():
    sid = flask_request.sid
    logging.info(f"Client disconnected: {sid}")
    stop_all_polling_for_client(sid)

@socketio.on('submit_task')
def handle_submit_task(data):
    sid = flask_request.sid
    logging.info(f"[SID: {sid}] Received 'submit_task' event. Type: {data.get('type')}")

    api_key = data.get('apiKey')
    payload = data.get('payload')
    task_type = data.get('type') 

    if not api_key or not payload or not task_type:
        logging.warning(f"[SID: {sid}] Invalid 'submit_task' data received.")
        emit('api_error', {'message': 'Invalid request data.', 'requestType': task_type}, to=sid)
        return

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

    if not api_key.startswith('Bearer '):
        api_key = f'Bearer {api_key}'

    response_data, status_code = call_sonauto_api(endpoint, method='POST', api_key=api_key, payload=payload)

    if status_code < 400:
        logging.info(f"[SID: {sid}] Task submission successful for type {task_type}. Task ID: {response_data.get('task_id')}")
        emit('task_response', {
            'requestType': task_type,
            'response': response_data
        }, to=sid)
        if (response_data.get('task_id')) {
            handle_get_status({'apiKey': api_key, 'taskId': response_data['task_id']}, sid_override=sid) 
        }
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
    sid = sid_override or flask_request.sid 

    task_id = data.get('taskId')
    api_key = data.get('apiKey')

    logging.info(f"[SID: {sid}] Received 'get_status' request for task: {task_id}")

    if not api_key or not task_id:
        logging.warning(f"[SID: {sid}] Invalid 'get_status' data received.")
        emit('api_error', {'message': 'Invalid status request data (missing key or task ID).', 'requestType': 'status'}, to=sid)
        return

    if not api_key.startswith('Bearer '):
        api_key = f'Bearer {api_key}'

    stop_polling_for_task(sid, task_id)

    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            logging.info(f"[SID: {sid}] Polling already active for task {task_id}. No action needed.")
            return 

    poll_thread = threading.Thread(target=poll_status_task, args=(sid, api_key, task_id), daemon=True)

    with poll_lock:
        if sid not in active_status_polls:
            active_status_polls[sid] = {}
        active_status_polls[sid][task_id] = poll_thread

    poll_thread.start()
    logging.info(f"[SID: {sid}] Polling thread started for task: {task_id}")
}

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
    socketio.run(app, host='0.0.0.0', port=port, debug=False, use_reloader=False) 
}

`;
    zip.file("app.py", appPyContent);

    const requirementsContent = `
Flask>=2.0
requests>=2.25
Flask-Cors>=3.0
Flask-SocketIO>=5.0 
python-engineio>=4.0 
python-socketio>=5.0 
Werkzeug>=2.0 
`;
    zip.file("requirements.txt", requirementsContent);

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
    source venv/bin/activate  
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
    export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; 
    \`\`\`
3.  The \`API_BASE_URL\` in \`config.js\` is now less critical for API calls but might still be used for things like the initial download button or if you add other standard HTTP endpoints later.
4.  Open the frontend \`index.html\` in your browser. Enter your Sonauto API key in the Authentication section.
5.  Use the forms to make requests. The requests will be sent via WebSocket to your local Python server, which will then call the Sonauto API using your key and push status updates back.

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

tabButtons[0].classList.add('active');
tabContents[0].classList.add('active');

function configureAttributionLink() {
    const attributionLink = document.getElementById('attribution-link');
    if (attributionLink) {
        attributionLink.textContent = ATTRIBUTION_TEXT;
        attributionLink.style.backgroundColor = ATTRIBUTION_BACKGROUND_COLOR;
        attributionLink.style.color = ATTRIBUTION_TEXT_COLOR;
        attributionLink.style.fontSize = `${ATTRIBUTION_FONT_SIZE}px`;
        attributionLink.style.padding = ATTRIBUTION_PADDING;
        attributionLink.style.borderRadius = `${ATTRIBUTION_BORDER_RADIUS}px`;
    }
}

setupWebSocket();
initDatabase();
configureAttributionLink();