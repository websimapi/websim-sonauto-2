/**
 * Configuration settings for the Sonauto API Showcase frontend (Direct API).
 */

/* @tweakable Base URL for the Sonauto API. Note: Direct browser calls may fail due to CORS. A proxy might be needed. */
export const SONAUTO_API_BASE_URL = "https://api.sonauto.ai/v1";

/* @tweakable Deprecated: Use PROXY_URLS instead. Optional URL for a CORS proxy server. If set, API calls will be routed through this proxy. */
export const PROXY_URL = ""; // Kept for potential reference but logic prioritizes PROXY_URLS

/* @tweakable Array of CORS proxy server URLs. The system will try these in order if direct calls fail. Leave empty [] to disable proxies. Add more URLs for fallback. Example: ['/api/proxy1', 'https://cors-anywhere.herokuapp.com/'] */
export const PROXY_URLS = [
    // Add your proxy URLs here. They will be tried in order.
    // e.g., "/api/cors-proxy", // If you set up a local proxy endpoint
    // e.g., "https://corsproxy.io/?", // Public proxy, use with caution & check terms
    // e.g., "https://proxy.example.com/" // Your own deployed proxy
];

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Interval for checking task status in milliseconds */
export const POLLING_INTERVAL_MS = 3000; // 3 seconds

/* @tweakable Max attempts for status polling before giving up */
export const MAX_POLLING_ATTEMPTS = 100; // 100 attempts * 3s = 300s = 5 minutes timeout

/* @tweakable Title to display for the gallery section */
export const GALLERY_TITLE = "Generated Music Gallery (This Session)";

/* @tweakable Max number of songs to display in the gallery */
export const GALLERY_MAX_DISPLAY = 20;

/* @tweakable Sort gallery by newest first */
export const GALLERY_SORT_NEWEST_FIRST = true; // Note: Sorting UI uses select value, not this directly

/* @tweakable Enable detailed song view when clicked */
export const GALLERY_ENABLE_DETAILED_VIEW = true;

/* @tweakable Height of the detailed view modal (in px) */
export const DETAILED_VIEW_HEIGHT = 550;

/* @tweakable Width of the detailed view modal (in px) */
export const DETAILED_VIEW_WIDTH = 650;

/* @tweakable Background color for the modal overlay */
export const MODAL_OVERLAY_BACKGROUND = "rgba(0, 0, 0, 0.75)";

/* @tweakable Border radius for the modal content (in px) */
export const MODAL_CONTENT_BORDER_RADIUS = 8;

/* @tweakable Font size for the modal close button (in px) */
export const MODAL_CLOSE_BUTTON_SIZE = 28;

/* @tweakable Animation duration for modal transitions (in ms) */
export const MODAL_ANIMATION_DURATION = 300;

/* @tweakable Whether to store task data in memory during the session */
export const ENABLE_TASK_STORAGE = true;

/* @tweakable Maximum number of task data entries to keep in memory */
export const MAX_TASK_STORAGE = 50;

/* @tweakable Default tags to use if no tags are provided */
export const DEFAULT_TAGS = ["sonauto", "ai-generated"];

/* @tweakable Priority order for generation parameters (tags, lyrics, prompt) */
export const GENERATION_PARAM_PRIORITY = ["lyrics", "prompt", "tags"];

/* @tweakable Maximum number of content parameters (tags, lyrics, prompt) to include in API calls */
export const MAX_CONTENT_PARAMS = 2; // API limitation: cannot provide all three

/* @tweakable Attribution link text */
export const ATTRIBUTION_TEXT = "Powered by Sonauto";

/* @tweakable Attribution link background color */
export const ATTRIBUTION_BACKGROUND_COLOR = "#000000";

/* @tweakable Attribution link text color */
export const ATTRIBUTION_TEXT_COLOR = "white";

/* @tweakable Attribution link font size (in px) */
export const ATTRIBUTION_FONT_SIZE = 14;

/* @tweakable Attribution link padding (use CSS units like px, em) */
export const ATTRIBUTION_PADDING = "8px 15px";

/* @tweakable Attribution link border radius (in px) */
export const ATTRIBUTION_BORDER_RADIUS = 4;

/* @tweakable Position from top of screen (in px) */
export const ATTRIBUTION_TOP_POSITION = 15;

/* @tweakable Position from right of screen (in px) */
export const ATTRIBUTION_RIGHT_POSITION = 15;

/* @tweakable Attribution link border color */
export const ATTRIBUTION_BORDER_COLOR = "#df1d48";

/* @tweakable Attribution link border width (in px) */
export const ATTRIBUTION_BORDER_WIDTH = 2;

/* @tweakable Attribution link logo width (in px) */
export const ATTRIBUTION_LOGO_WIDTH = 24;

/* @tweakable Attribution link logo margin (right margin, in px) */
export const ATTRIBUTION_LOGO_MARGIN = 8;

/* @tweakable Whether to store status updates in task data history */
export const STORE_STATUS_HISTORY = true;

/* @tweakable Maximum number of status entries to store per song in memory */
export const MAX_STATUS_HISTORY = 25;

/* @tweakable Whether to store prompt data with songs in memory */
export const STORE_PROMPT_DATA = true;

/* @tweakable What prompt data to include in memory entries */
export const PROMPT_DATA_FIELDS = [
    "tags", "prompt", "lyrics", "instrumental", "prompt_strength", "seed",
    "output_format", "output_bit_rate", "side", "extend_duration", "crop_duration",
    "sections", "selection_crop", "audio_url", "num_songs" // Keep track of original inputs
];

/* @tweakable Text shown while gallery songs are loading */
export const GALLERY_LOADING_TEXT = "Loading songs...";

/* @tweakable Text shown in gallery when no songs are available */
export const GALLERY_EMPTY_TEXT = "No songs generated yet in this session.";

/* @tweakable File size limit (in MB) for Base64 audio upload */
export const MAX_UPLOAD_SIZE_MB = 40;