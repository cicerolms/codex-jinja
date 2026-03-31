import { renderTemplate } from "./renderer.js";
import { createTranslator, getLabel, mergeMessages } from "./i18n.js";

function createRenderer(options = {}) {
  const defaultTemplates = options.templates || {};
  const defaultContext = options.globals || {};

  return {
    render(name, context = {}, templates = defaultTemplates) {
      return renderTemplate(name, { ...defaultContext, ...context }, templates);
    },
    renderTemplate(name, context = {}, templates = defaultTemplates) {
      return renderTemplate(name, { ...defaultContext, ...context }, templates);
    }
  };
}

export { createRenderer, createTranslator, getLabel, mergeMessages, renderTemplate };
