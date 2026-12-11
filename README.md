# Level Lock

Lock, unlock and monitor your [Level](https://level.co) smart locks from [Gladys Assistant](https://gladysassistant.com), through the Level cloud: lock state, door open/closed, low battery, scene triggers and actions, and a dashboard widget.

> The Level cloud API is unofficial: it follows the notes of the Home Assistant
> [Level Lock Cloud](https://github.com/dustyman145/ha-level-lock-cloud) integration
> and may change without notice. Not affiliated with Level Home Inc.

An external integration for Gladys, built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-level-lock/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Level Lock** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-level-lock · Open in a codespace: https://codespaces.new/prohand/gladys-level-lock

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-level-lock:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
