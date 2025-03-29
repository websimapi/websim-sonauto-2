/**
 * Configuration settings for the Sonauto API Showcase frontend.
 */

/* @tweakable Base URL for the backend API proxy (HTTP for initial setup/download, potentially WebSocket URL if different) */
export const API_BASE_URL = "http://127.0.0.1:5000"; // Default to local proxy HTTP URL

/* @tweakable WebSocket URL for real-time communication with the backend proxy */
export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Default to local proxy WebSocket URL

/* @tweakable Whether to automatically subscribe to status updates when a task is created */
export const AUTO_SUBSCRIBE_TO_STATUS = true;

/* @tweakable How long to wait before retrying a failed socket connection (in ms) */
export const SOCKET_RECONNECT_DELAY = 3000;

/* @tweakable Maximum number of retry attempts for socket connection */
export const SOCKET_MAX_RETRY_ATTEMPTS = 5;

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Polling interval in milliseconds used by the *backend* to check Sonauto task status */
export const STATUS_POLL_INTERVAL = 5000; // 5 seconds - Note: This now primarily affects the backend polling

/* @tweakable Maximum number of consecutive status polling errors before stopping */
export const MAX_STATUS_POLLING_ERRORS = 3;

/* @tweakable Number of task IDs to remember in recent tasks list */
export const RECENT_TASKS_HISTORY = 10;

/* @tweakable Whether to auto-retry connection on failure */
export const AUTO_RETRY_CONNECTION = true;

/* @tweakable Title to display for the gallery section */
export const GALLERY_TITLE = "Sonauto Generated Music Gallery";

/* @tweakable Max number of songs to display in the gallery */
export const GALLERY_MAX_DISPLAY = 20;

/* @tweakable Sort gallery by newest first */
export const GALLERY_SORT_NEWEST_FIRST = true;

/* @tweakable Allow users to like songs in gallery */
export const GALLERY_ENABLE_LIKES = true;

/* @tweakable Whether users can only like each song once */
export const GALLERY_LIKES_ONCE_PER_USER = true;

/* @tweakable Enable detailed song view when clicked */
export const GALLERY_ENABLE_DETAILED_VIEW = true;

/* @tweakable Height of the detailed view modal (in px) */
export const DETAILED_VIEW_HEIGHT = 500;

/* @tweakable Width of the detailed view modal (in px) */
export const DETAILED_VIEW_WIDTH = 600;

/* @tweakable Background color for the modal overlay */
export const MODAL_OVERLAY_BACKGROUND = "rgba(0, 0, 0, 0.7)";

/* @tweakable Border radius for the modal content (in px) */
export const MODAL_CONTENT_BORDER_RADIUS = 8;

/* @tweakable Font size for the modal close button (in px) */
export const MODAL_CLOSE_BUTTON_SIZE = 24;

/* @tweakable Animation duration for modal transitions (in ms) */
export const MODAL_ANIMATION_DURATION = 300;

/* @tweakable Whether to store task data when tasks are submitted */
export const ENABLE_TASK_STORAGE = true;

/* @tweakable Maximum number of task data entries to keep in memory */
export const MAX_TASK_STORAGE = 50;

/* @tweakable Default tags to use if no tags are provided */
export const DEFAULT_TAGS = ["sonauto", "ai-generated"];

/* @tweakable Priority order for generation parameters (tags, lyrics, prompt) */
export const GENERATION_PARAM_PRIORITY = ["lyrics", "prompt", "tags"];

/* @tweakable Maximum number of content parameters to include in API calls */
export const MAX_CONTENT_PARAMS = 2;

/* @tweakable Attribution link text */
export const ATTRIBUTION_TEXT = "Powered by Sonauto";

/* @tweakable Attribution link background color */
export const ATTRIBUTION_BACKGROUND_COLOR = "#5a4fcf";

/* @tweakable Attribution link text color */
export const ATTRIBUTION_TEXT_COLOR = "white";

/* @tweakable Attribution link font size (in px) */
export const ATTRIBUTION_FONT_SIZE = 14;

/* @tweakable Attribution link padding (in px) */
export const ATTRIBUTION_PADDING = "8px 15px";

/* @tweakable Attribution link border radius (in px) */
export const ATTRIBUTION_BORDER_RADIUS = 4;