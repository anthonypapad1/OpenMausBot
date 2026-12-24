# Engineering docs

These pages are for people working on Corso's code. If you use Corso, the
[help center](https://runcorso.ai/docs) is the place to go.

Corso is built on [OpenMausBot](https://github.com/milind-soni/OpenMausBot), so commands, settings and folders keep names
such as `openmausbot`, `OMB_` and `maus`. Some pages describe parts Corso does not offer yet, such as its own server image.

## Start here

- [What a change has to pass](../CONTRIBUTING.md) and [how CI picks its checks](ci.md)
- [Trying a change safely](verification/README.md), in a throwaway copy
- [How Corso looks](../STYLE.md) and [the rules for building screens](../DESIGN.md)
- [Making a release](releasing.md)

## How the app works

- [What an AI engine has to do](runtime-contract.md), [custom engines](custom-engines.md), [other model providers](model-providers.md) and [tool selection](tool-selection.md)
- [Memory](memory.md), [files](files.md), [voice](voice-mode.md) and [pictures](image-generation.md)
- [What needs a yes](approval-levels.md), [routines](routine-schedules.md) and [work a Desk starts itself](proactive-routines.md)
- [Connected apps](composio.md) and [MCP servers](custom-mcp-servers.md)
- [Using the computer](computer-use-integration.md) and [the Desks' browser](browser-packaging.md)

## Privacy and safety

- [Everything the app can share](analytics.md)
- [Security policy](../SECURITY.md)
- [Spending limits](usage-caps.md) and [passwords from Bitwarden](bitwarden.md)
