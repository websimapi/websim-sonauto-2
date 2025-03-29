/**
 * Configuration settings for the Sonauto API Showcase frontend.
 */

/* @tweakable Base URL for the backend API proxy (HTTP for initial setup/download) */
export const API_BASE_URL = "http://127.0.0.1:5000"; // Default to local proxy HTTP URL

/* @tweakable WebSocket URL for real-time communication with the backend proxy */
export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Default to local proxy WebSocket URL

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Polling interval in milliseconds used by the *backend* to check Sonauto task status */
export const STATUS_POLL_INTERVAL = 5000; // 5 seconds - Note: This now primarily affects the backend polling

/* @tweakable The name of the database collection for storing songs */
export const SONG_COLLECTION_TYPE = 'sonauto_songs_v1';

/* @tweakable Number of songs to display per page in the gallery */
export const GALLERY_ITEMS_PER_PAGE = 10;

/* @tweakable Time in milliseconds after which an inactive task entry (task ID received but not completed) is removed from memory */
export const STALE_TASK_CLEANUP_THRESHOLD = 2 * 60 * 60 * 1000; // 2 hours