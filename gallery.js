import * as config from './config.js';
import * as state from './state.js'; // To get task data when saving songs
import * as ui from './ui.js'; // To access gallery DOM elements

// --- Websim Database ---
/* @tweakable Initialize WebsimSocket for gallery database */
let room = null; // Initialize later

export function initGallery() {
    // Initialize WebsimSocket if not already done
    if (!room && typeof WebsimSocket !== 'undefined') {
        /* @tweakable The WebsimSocket room name for storing songs */
        const WEBSIM_ROOM_NAME = "sonauto_gallery";
        room = new WebsimSocket(WEBSIM_ROOM_NAME);
        console.log(`WebsimSocket initialized for room: ${WEBSIM_ROOM_NAME}`);

        // Set gallery title from config
        if (ui.elements.galleryTitle) {
            ui.elements.galleryTitle.textContent = config.GALLERY_TITLE;
        }
        if (ui.elements.gallerySortSelect) {
            ui.elements.gallerySortSelect.value = config.GALLERY_DEFAULT_SORT;
        }

        // Load initial songs
        loadGallerySongs();

        // Subscribe to song collection changes for real-time updates
        room.collection('song').subscribe(songs => {
            renderGallery(songs); // Re-render when songs change
        });

        // Initialize detailed view modal structure if enabled
        if (config.GALLERY_ENABLE_DETAILED_VIEW) {
            initDetailedViewModal();
        }

        // Subscribe to 'like' collection changes if likes are enabled
        if (config.GALLERY_ENABLE_LIKES) {
            room.collection('like').subscribe(() => {
                // No direct action needed here, the 'song' subscription handles re-rendering
                // which will pick up updated like counts implicitly.
                console.log("Like data changed, gallery will refresh via song subscription.");
            });
        }

    } else if (!room) {
        console.warn("WebsimSocket not found. Gallery features requiring database will be disabled.");
        if (ui.elements.galleryContainer) {
            ui.elements.galleryContainer.innerHTML = `<div class="gallery-loading">Gallery database unavailable.</div>`;
        }
    }
}

// --- Load and Render Gallery ---

export function loadGallerySongs() {
    if (!room) {
        console.warn("Cannot load songs: WebsimSocket not initialized.");
        if (ui.elements.galleryContainer) ui.elements.galleryContainer.innerHTML = `<div class="gallery-loading">Gallery database unavailable.</div>`;
        return;
    }
    if (ui.elements.galleryContainer) {
        ui.elements.galleryContainer.innerHTML = `<div class="gallery-loading">${config.GALLERY_LOADING_TEXT}</div>`;
    }
    // GetList is synchronous in WebsimSocket v1
    const songs = room.collection('song').getList();
    renderGallery(songs);
}

function renderGallery(songs) {
    const container = ui.elements.galleryContainer;
    const sortSelect = ui.elements.gallerySortSelect;
    if (!container || !sortSelect) return;

    if (!songs || songs.length === 0) {
        container.innerHTML = `<div class="gallery-loading">${config.GALLERY_EMPTY_TEXT}</div>`;
        return;
    }

    // Sort songs
    const sortOption = sortSelect.value;
    let sortedSongs = [...songs]; // Create a mutable copy

    if (sortOption === 'newest') {
        // getList() returns newest first by default
    } else if (sortOption === 'oldest') {
        sortedSongs.reverse();
    } else if (sortOption === 'most-liked') {
        sortedSongs.sort((a, b) => (b.likes || 0) - (a.likes || 0));
    }

    // Limit display
    sortedSongs = sortedSongs.slice(0, config.GALLERY_MAX_DISPLAY);

    // Clear container
    container.innerHTML = '';

    // Get user's likes (only if likes are enabled)
    const userLikes = config.GALLERY_ENABLE_LIKES ? room.collection('like').getList() : [];

    // Render each song
    sortedSongs.forEach(song => {
        const songCard = createSongCard(song, userLikes);
        container.appendChild(songCard);
    });
}

function createSongCard(song, userLikes) {
    const card = document.createElement('div');
    card.className = 'song-card';
    card.dataset.songId = song.id; // Store ID for potential interactions

    const title = document.createElement('div');
    title.className = 'song-card-title';
    title.textContent = song.title || 'Untitled Song';

    const info = document.createElement('div');
    info.className = 'song-card-info';
    const creationDate = song.created_at ? new Date(song.created_at).toLocaleDateString() : 'Unknown Date';
    info.textContent = `By ${song.username || 'Anon'} on ${creationDate}`;

    const tagsContainer = document.createElement('div');
    tagsContainer.className = 'song-card-tags';
    if (song.tags?.length > 0) {
        song.tags.slice(0, 5).forEach(tag => { // Limit displayed tags
            const tagSpan = document.createElement('span');
            tagSpan.className = 'song-card-tag';
            tagSpan.textContent = tag;
            tagsContainer.appendChild(tagSpan);
        });
    }

    const audio = document.createElement('audio');
    audio.controls = true;
    audio.src = song.audio_url;
    audio.preload = "metadata"; // Avoid loading full audio immediately

    const controls = document.createElement('div');
    controls.className = 'song-card-controls';

    // Like Button (if enabled)
    if (config.GALLERY_ENABLE_LIKES) {
        const hasUserLiked = userLikes.some(like => like.song_id === song.id);
        const likeButton = document.createElement('div');
        likeButton.className = `song-card-like ${hasUserLiked ? 'liked' : ''}`;
        likeButton.innerHTML = `<span class="like-icon">♥</span> <span class="like-count">${song.likes || 0}</span>`;

        likeButton.addEventListener('click', async (e) => {
            e.stopPropagation(); // Prevent card click
            if (!room) return;

            const currentLikes = room.collection('like').getList(); // Get fresh list
            const alreadyLiked = currentLikes.some(like => like.song_id === song.id);

            // Only allow liking if not already liked (respecting config)
            if (!alreadyLiked || !config.GALLERY_LIKES_ONCE_PER_USER) {
                try {
                    // Add the like record
                    await room.collection('like').create({ song_id: song.id });
                    console.log(`Liked song ${song.id}`);

                    // Optimistically update the count in the database
                    // Note: A more robust solution might use a server-side function
                    // to increment atomically, but this works for Websim.
                    const currentSongData = room.collection('song').get(song.id);
                    if (currentSongData) {
                        const newLikeCount = (currentSongData.likes || 0) + 1;
                        await room.collection('song').update(song.id, { likes: newLikeCount });
                        // The 'song' subscription will trigger a re-render with the new count.
                    }

                } catch (error) {
                    console.error("Error liking song:", error);
                }
            } else {
                console.log("Already liked or cannot like multiple times.");
            }
        });
        controls.appendChild(likeButton);
    }

    card.appendChild(title);
    card.appendChild(info);
    card.appendChild(tagsContainer);
    card.appendChild(audio);
    card.appendChild(controls);

    // Add click listener for detailed view (if enabled)
    if (config.GALLERY_ENABLE_DETAILED_VIEW) {
        card.addEventListener('click', () => {
            showSongDetailsModal(song);
        });
    }

    return card;
}


// --- Database Interaction ---

export async function saveOrUpdateGallerySong(taskId, audioUrl) {
    if (!room) return;

    // Check if a song with this task_id already exists
    const existingSongs = room.collection('song').getList().filter(s => s.task_id === taskId);

    const taskMetadata = state.getTaskData(taskId) || {};

    const songData = {
        // Use prompt/tags/lyrics for title if available, otherwise default
        title: taskMetadata.prompt || taskMetadata.tags?.join(', ') || taskMetadata.lyrics?.substring(0, 30) || `Generated Song`,
        audio_url: audioUrl,
        tags: taskMetadata.tags || [],
        prompt: taskMetadata.prompt || '',
        lyrics: taskMetadata.lyrics || '',
        task_id: taskId,
        status_history: taskMetadata.status_history || [],
        prompt_data: taskMetadata.prompt_data || {},
        // likes will be added/updated separately or default to 0 on create
        // username and created_at are handled by websim
    };

    // Limit title length
    songData.title = songData.title.substring(0, 80); // Max 80 chars for title


    if (existingSongs.length > 0) {
        // If multiple songs exist for the task_id (e.g., num_songs=2),
        // try to update the one matching the audioUrl, or the first one found.
        let updated = false;
        for (const existingSong of existingSongs) {
            if (existingSong.audio_url === audioUrl) {
                // Update this specific existing song entry
                console.log(`Updating existing song in gallery (Task ID: ${taskId}, URL: ${audioUrl})`);
                // Merge new data, keeping existing likes
                const updatePayload = { ...songData, likes: existingSong.likes || 0 };
                await room.collection('song').update(existingSong.id, updatePayload);
                updated = true;
                break; // Stop after updating the matching song
            }
        }
        // If no song with matching URL was found, update the first one (less ideal)
        if (!updated) {
            console.log(`Updating first found song for Task ID ${taskId} with new URL ${audioUrl}`);
            const firstExisting = existingSongs[0];
            const updatePayload = { ...songData, likes: firstExisting.likes || 0 };
            await room.collection('song').update(firstExisting.id, updatePayload);
        }

    } else {
        // No existing song for this task_id, create a new one
        console.log(`Saving new song to gallery (Task ID: ${taskId})`);
        songData.likes = 0; // Initialize likes for new song
        await room.collection('song').create(songData);
    }
}


// --- Detailed View Modal ---

function initDetailedViewModal() {
    if (document.getElementById('song-detail-modal')) return; // Already initialized

    const modalOverlay = document.createElement('div');
    modalOverlay.className = 'modal-overlay';
    modalOverlay.id = 'song-detail-modal';
    // Apply transition styles directly or rely on CSS
    modalOverlay.style.transition = `opacity ${config.MODAL_ANIMATION_DURATION}ms ease, visibility ${config.MODAL_ANIMATION_DURATION}ms ease`;


    const modalContent = document.createElement('div');
    modalContent.className = 'modal-content';
    modalContent.style.width = `${config.DETAILED_VIEW_WIDTH}px`;
    modalContent.style.maxHeight = `${config.DETAILED_VIEW_MAX_HEIGHT}px`;
    modalContent.style.borderRadius = `${config.MODAL_CONTENT_BORDER_RADIUS}px`;
    modalContent.style.backgroundColor = '#fff'; // Ensure background

    const closeButton = document.createElement('button');
    closeButton.className = 'modal-close';
    closeButton.innerHTML = '&times;';
    closeButton.style.fontSize = `${config.MODAL_CLOSE_BUTTON_SIZE}px`;
    closeButton.addEventListener('click', () => hideModal(modalOverlay));

    const songDetailsContainer = document.createElement('div');
    songDetailsContainer.id = 'song-details-container'; // Content will be injected here

    modalContent.appendChild(closeButton);
    modalContent.appendChild(songDetailsContainer);
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);

    // Close modal on overlay click
    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) {
            hideModal(modalOverlay);
        }
    });

    // Close modal on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalOverlay.classList.contains('active')) {
            hideModal(modalOverlay);
        }
    });
}

function showSongDetailsModal(song) {
    const modal = document.getElementById('song-detail-modal');
    const container = document.getElementById('song-details-container');
    if (!modal || !container) return;

    container.innerHTML = ''; // Clear previous content

    // Header
    const header = document.createElement('div');
    header.className = 'song-details-header';
    const title = document.createElement('h2');
    title.className = 'song-details-title';
    title.textContent = song.title || 'Untitled Song';
    const meta = document.createElement('div');
    meta.className = 'song-details-meta';
    const creationDate = song.created_at ? new Date(song.created_at).toLocaleDateString() : 'Unknown Date';
    meta.innerHTML = `
        <span>By ${song.username || 'Anonymous'} on ${creationDate}</span>
        <span>${song.likes || 0} ${song.likes === 1 ? 'like' : 'likes'}</span>
    `;
    header.appendChild(title);
    header.appendChild(meta);
    container.appendChild(header);

    // Audio
    const audio = document.createElement('audio');
    audio.className = 'song-details-audio';
    audio.controls = true;
    audio.src = song.audio_url;
    audio.preload = "auto"; // Load full audio when modal opens
    container.appendChild(audio);

    // Helper to create sections
    const createSection = (titleText, contentHtml, contentClass = '', isCode = false) => {
        if (!contentHtml || (typeof contentHtml === 'string' && !contentHtml.trim())) return ''; // Don't create empty sections
        const section = document.createElement('div');
        section.className = 'song-details-section';
        const sectionTitle = document.createElement('h3');
        sectionTitle.textContent = titleText;
        section.appendChild(sectionTitle);

        const contentDiv = document.createElement(isCode ? 'pre' : 'div');
        if (contentClass) contentDiv.className = contentClass;
        if (isCode) {
            const code = document.createElement('code');
            code.textContent = contentHtml;
            contentDiv.appendChild(code);
            contentDiv.className += ' song-details-prompt-data'; // Use existing style for code blocks
        } else {
            contentDiv.innerHTML = contentHtml; // Use innerHTML for non-code content
        }
        section.appendChild(contentDiv);
        return section.outerHTML; // Return as HTML string to append later
    };


    // Tags
    let tagsHtml = '';
    if (song.tags?.length > 0) {
        tagsHtml = '<div class="song-details-tags">';
        song.tags.forEach(tag => { tagsHtml += `<span class="song-details-tag">${tag}</span>`; });
        tagsHtml += '</div>';
    }

    // Status History
    let statusHtml = '';
    if (song.status_history?.length > 0) {
        statusHtml = '<div class="song-details-status-history">';
        song.status_history.slice().reverse().forEach(status => {
            const timestamp = status.timestamp ? new Date(status.timestamp).toLocaleString() : 'N/A';
            const statusClass = `status-${(status.status || 'UNKNOWN').replace(/ /g, '_')}`;
            statusHtml += `<div class="status-item ${statusClass}">
                <span class="status-timestamp">${timestamp}</span>
                <span class="status-text">${status.status || 'UNKNOWN'} ${status.error_message ? `(${status.error_message})` : ''}</span>
            </div>`;
        });
        statusHtml += '</div>';
    }

    // Assemble sections using the helper
    let sectionsHtml = '';
    sectionsHtml += createSection('Prompt', song.prompt || '', 'song-details-prompt');
    sectionsHtml += createSection('Tags', tagsHtml); // Tags content is already HTML
    sectionsHtml += createSection('Lyrics', song.lyrics?.replace(/\n/g, '<br>') || '', 'song-details-lyrics');
    sectionsHtml += createSection('Generation History', statusHtml); // Status content is already HTML
    sectionsHtml += createSection('Generation Parameters', song.prompt_data ? JSON.stringify(song.prompt_data, null, 2) : '', '', true); // Render prompt data as code
    sectionsHtml += createSection('Task ID', song.task_id || 'Not available', 'song-details-taskid', true); // Render Task ID as code

    // Append generated sections HTML
    container.innerHTML += sectionsHtml;

    // Show modal
    modal.classList.add('active');
    modal.style.opacity = '1';
    modal.style.visibility = 'visible';
}


function hideModal(modalOverlay) {
    if (modalOverlay) {
        modalOverlay.style.opacity = '0';
        modalOverlay.style.visibility = 'hidden';
        modalOverlay.classList.remove('active');
        // Stop audio playback when modal closes
        const audioPlayer = modalOverlay.querySelector('audio');
        if (audioPlayer) {
            audioPlayer.pause();
            audioPlayer.currentTime = 0; // Optional: reset playback position
        }
    }
}
