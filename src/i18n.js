function getLabel(messages, key) {
  return String(key)
    .split(".")
    .reduce((value, segment) => {
      if (value == null || typeof value !== "object") {
        return undefined;
      }
      return value[segment];
    }, messages);
}

function mergeMessages(...sources) {
  return Object.assign({}, ...sources);
}

function createTranslator(messages = {}, fallbackMessages = {}) {
  return function translate(key, defaultValue = "") {
    const value = getLabel(messages, key);
    if (value != null && value !== "") {
      return value;
    }

    const fallbackValue = getLabel(fallbackMessages, key);
    if (fallbackValue != null && fallbackValue !== "") {
      return fallbackValue;
    }

    return defaultValue || key;
  };
}

export { createTranslator, getLabel, mergeMessages };
