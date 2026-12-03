/** URL search params owned by the inventory and the collector detail drawer. */
export const SEARCH_PARAM = 'search';
export const STATUS_PARAM = 'status';
export const COLLECTOR_TYPE_PARAM = 'collector_type';
export const MATCHER_PARAM = 'matcher';
export const COLLECTOR_ID_PARAM = 'collector_id';
export const COLLECTOR_TAB_PARAM = 'collector_tab';
export const COLLECTOR_HEALTH_PARAM = 'collector_health';
export const ATTRIBUTE_ACTION_PARAM = 'action';
export const ATTRIBUTE_ACTION_EDIT = 'edit';

/** Rows fetched per ListCollectors page (infinite scroll). */
export const PAGE_SIZE = 100;
/** Background refresh of the list so `Last connection` and status stay fresh. */
export const LIST_POLL_INTERVAL_MS = 30_000;
/** After a mutation the list polls faster for a short while to pick up the change. */
export const BOOSTED_POLL_INTERVAL_MS = 5_000;
export const BOOST_DURATION_MS = 60_000;
/** IDs sent per BulkUpdateCollectors / BulkDeleteCollectors call. */
export const BULK_CHUNK_SIZE = 100;

/** Server-side limits on remote attributes. */
export const ATTRIBUTE_MAX_LENGTH = 63;
export const RESERVED_ATTRIBUTE_PREFIX = 'collector.';
export const COLLECTOR_ID_ATTRIBUTE = 'collector.ID';
export const ATTRIBUTE_NAME_REGEX = /^[a-zA-Z_][a-zA-Z0-9_.\-/]*$/;

export const COLUMNS_STORAGE_KEY = 'collectorfleetmanager.inventory.columns.v1';

export const SEARCH_DEBOUNCE_MS = 300;
