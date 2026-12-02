const STORAGE_KEY = 'soil_passport_state';
const MAX_HISTORY = 50;

export const AI_MODES = Object.freeze({ OFFLINE: 'offline', ONLINE: 'online' });

const defaultState = () => ({
  scanCount: 0,
  analysisCount: 0,
  errorCount: 0,
  successCount: 0,
  history: [],
  aiMode: AI_MODES.OFFLINE,
  autoSave: true,
  zoom: 1,
  resolution: '1280x720',
  readings: { temperature: '', moisture: '' }
});

function readSaved(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Keeps only saved values of the expected type, so old or damaged data cannot break the app. */
function mergeSaved(saved) {
  const state = defaultState();
  for (const [key, fallback] of Object.entries(state)) {
    const value = saved[key];
    const sameType = Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback;
    if (sameType) state[key] = value;
  }
  if (!Object.values(AI_MODES).includes(state.aiMode)) state.aiMode = AI_MODES.OFFLINE;
  return state;
}

/**
 * Everything the app remembers, kept only in this phone's browser storage.
 * Storage can be full or blocked; neither may ever break a scan.
 */
export function createStore(storage) {
  const state = mergeSaved(readSaved(storage));

  function save() {
    // When storage is full, give up the oldest records rather than the newest.
    for (;;) {
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(state));
        return;
      } catch {
        if (state.history.length === 0) return;
        state.history.pop();
      }
    }
  }

  return {
    state,
    save,
    addEntry(entry) {
      state.history = [entry, ...state.history].slice(0, MAX_HISTORY);
      save();
    },
    removeEntry(id) {
      state.history = state.history.filter((entry) => entry.id !== id);
      save();
    },
    clearHistory() {
      state.history = [];
      save();
    },
    resetSettings() {
      const { aiMode, autoSave } = defaultState();
      Object.assign(state, { aiMode, autoSave });
      save();
    }
  };
}

/** The filter and search shown on the DATA tab. */
export function filterHistory(history, { status = 'all', search = '' }, formatTime = (t) => t) {
  const term = search.trim().toLowerCase();
  return history.filter((entry) => {
    if (status !== 'all' && entry.status !== status) return false;
    if (!term) return true;
    return entry.text.toLowerCase().includes(term)
      || formatTime(entry.takenAt).toLowerCase().includes(term);
  });
}

export function successRate({ analysisCount, successCount }) {
  return analysisCount === 0 ? '0%' : `${Math.round((successCount / analysisCount) * 100)}%`;
}
