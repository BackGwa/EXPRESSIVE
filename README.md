<div align="center"><br>

![EXPRESSIVE](.github/assets/banner.png)

**EXPRESSIVE** is an agentic editing system for After Effects that works on your projects together with you, right inside the application.

It understands your project and what you mean, and intelligently turns your intent into precise edits, from keyframes and expressions to shapes, text and the render queue.  
<br>

[![GitHub Contributors](https://img.shields.io/github/contributors/EXPRESSIVE-AE/EXPRESSIVE)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/graphs/contributors)
[![GitHub Forks](https://img.shields.io/github/forks/EXPRESSIVE-AE/EXPRESSIVE)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/network/members)
[![GitHub Stars](https://img.shields.io/github/stars/EXPRESSIVE-AE/EXPRESSIVE)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/stargazers)
[![GitHub Issues](https://img.shields.io/github/issues/EXPRESSIVE-AE/EXPRESSIVE)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/issues)
[![License](https://img.shields.io/github/license/EXPRESSIVE-AE/EXPRESSIVE)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/blob/main/LICENSE)  
[![Release](https://img.shields.io/github/v/release/EXPRESSIVE-AE/EXPRESSIVE)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/releases)
[![Release Workflow](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/actions/workflows/release.yml/badge.svg)](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/actions)  

<br>
</div>

## Features
![Editing agent, Automatic context, Customization](.github/assets/features.png)

## Getting Started
EXPRESSIVE requires After Effects 27.1 or later.

> [!NOTE]
> For now, only BYOK with an Anthropic API key is supported.

> [!IMPORTANT]
> After Effects 27.1 is currently available only as After Effects (Beta), where Creative Cloud cannot install the `.ccx` package yet.

1. Download the latest `.ccx` package from [Releases](https://github.com/EXPRESSIVE-AE/EXPRESSIVE/releases)
2. Open the downloaded file to install it through Creative Cloud
3. Open the panel from **Window > UXP Plugins** in After Effects

## Build
1. Clone the repository
```bash
git clone https://github.com/EXPRESSIVE-AE/EXPRESSIVE.git
cd EXPRESSIVE
```

2. Install dependencies
```bash
npm install
```

3. Build the plugin
```bash
npm run build
```

Built files will be generated in the `dist` directory.

## Contributing
Thank you for contributing to EXPRESSIVE!
For contribution guidelines, branch naming conventions, and PR guidelines, please refer to [CONTRIBUTING.md](./CONTRIBUTING.md).

![Contributors](https://contrib.rocks/image?repo=EXPRESSIVE-AE/EXPRESSIVE)

## License
This project is distributed under the Apache License 2.0. See the [LICENSE](./LICENSE) file for more details.
