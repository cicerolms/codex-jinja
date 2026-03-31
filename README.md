# @cicerolms/codex-jinja

A small Jinja-like renderer for SSR projects, plus minimal i18n helpers.

## Install

```bash
npm install git+ssh://git@github.com/cicerolms/codex-jinja.git
```

## API

```js
import { createRenderer, createTranslator, renderTemplate } from "@cicerolms/codex-jinja";
```

### `renderTemplate(name, context, templates)`

Render a named template from a template map.

### `createRenderer(options?)`

Create a renderer instance with optional default templates and globals.

### `createTranslator(messages, fallbackMessages?)`

Create a label lookup function with dotted-path access and fallback behavior.

## Supported template features

- Variables: `{{ name }}`
- Includes: `{% include "partial.j2" %}`
- Conditionals: `{% if %}`, `{% elif %}`, `{% else %}`
- Loops: `{% for item in items %}`
- `loop.first`, `loop.last`, `loop.index`, `loop.index0`
- Filters: `safe`, `escape`, `e`, `lower`, `upper`, `default`, `length`

This is a controlled Jinja-like subset, not full Python Jinja2 compatibility.
