# OpenBento

**A beautiful, open-source bento grid generator for creating stunning link-in-bio pages**

[![Deploy to GitHub Pages](https://github.com/yoanbernabeu/openbento/actions/workflows/deploy.yml/badge.svg)](https://github.com/yoanbernabeu/openbento/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

[Live Demo](https://yoanbernabeu.github.io/openbento/) • [Report Bug](https://github.com/yoanbernabeu/openbento/issues) • [Request Feature](https://github.com/yoanbernabeu/openbento/issues)

---

## ✨ Features

- 🎨 **Drag & Drop Builder** - Easily create bento grid layouts
- 🖼️ **Multiple Block Types** - Text, images, links, social profiles, and more
- 🎭 **Customizable Themes** - Personalize colors, fonts, and styles
- 📱 **Responsive Design** - Looks great on all devices
- 💾 **Export Options** - Download as HTML or image
- 🚀 **No Backend Required** - 100% client-side application

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or higher)

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/yoanbernabeu/openbento.git
   cd openbento
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser

### Landing Page (Optional)

By default, the app opens directly on the builder (no landing page) to make self-hosting easier.

To enable the landing page:
```bash
VITE_ENABLE_LANDING=true npm run dev
```

For production builds:
```bash
VITE_ENABLE_LANDING=true npm run build
```

### Build for Production

```bash
npm run build
```

The built files will be in the `dist` directory.

### Backups and static exports

Use **Export as JSON** to back up an editable project. Importing the file creates a separate bento with fresh IDs and restores profile styling, links, background settings and block positions. Keep the backup private. If the editor reports a storage error, download the current JSON before closing the tab.

Use **Deploy** to download a public site. Choose the target, unzip the archive and follow its `DEPLOY.md`. The archive contains only the generated site and deployment files. Uploaded images travel with the page. External image URLs, social icons, maps and fresh YouTube data still require a connection. Local previews and pages opened directly from disk do not send analytics events.

See [Analytics](ANALYTICS.md) for the optional local setup and dashboard.

### Local checks

With Node.js 20.19+ or 22.12+ and installed dependencies, run the following commands at the repository root.

```bash
npm run typecheck
npm test
npm run build
```

The tests use synthetic browser storage, unpack all six deployment formats and simulate analytics events without contacting Supabase.

## 🤝 Contributing

Contributions are welcome! Please read our [Contributing Guide](CONTRIBUTING.md) and [Code of Conduct](CODE_OF_CONDUCT.md) before submitting a pull request.

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 👤 Author

**Yoan Bernabeu**

- GitHub: [@yoanbernabeu](https://github.com/yoanbernabeu)
- Twitter: [@yloanbernabeu](https://twitter.com/yOyO38)

---

<div align="center">
Made with ❤️ by the open-source community
</div>
