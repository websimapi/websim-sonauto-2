/**
 * Configuration settings for the Sonauto API Showcase frontend.
 */

/* @tweakable Base URL for the backend API proxy (HTTP for initial setup/download, potentially WebSocket URL if different) */
export const API_BASE_URL = "http://127.0.0.1:5000"; // Default to local proxy HTTP URL

/* @tweakable WebSocket URL for real-time communication with the backend proxy */
export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Default to local proxy WebSocket URL

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

// Add other tweakable constants as needed
/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Polling interval in milliseconds used by the *backend* to check Sonauto task status */
export const STATUS_POLL_INTERVAL = 5000; // 5 seconds - Note: This now primarily affects the backend polling

/* @tweakable The name of the database collection for storing songs */
export const SONG_COLLECTION_TYPE = 'sonauto_songs_v2'; // Incremented version due to adding 'generationType'

/* @tweakable Number of songs to display per page in the gallery */
export const GALLERY_ITEMS_PER_PAGE = 10;

// Note: Frontend stale task cleanup intervals are defined directly in script.js with @tweakable comments.