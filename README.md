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
- 💾 **Export Options** - Download an editable JSON backup or a ZIP for your host
- 🚀 **No Backend Required** - Edit locally, with optional analytics for published sites

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (20.19+ or 22.12+, including current LTS)

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/anisayari/openbento.git
   cd openbento
   ```

2. Install dependencies:
   ```bash
   npm ci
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

The built files will be in the `dist` directory. Tailwind is compiled at build time. The editor loads its styles and variable Inter font from that directory, including the font license. No third-party script runs to generate CSS in the browser.

The build provides directory indexes for `preview/` and `analytics/` so these links also work on static hosts. The analytics dashboard still requires local development mode. Use `GITHUB_ACTIONS=true npm run build` for the `/openbento/` base path used by GitHub Pages. Run `npm run check:build` after either build to verify the local assets and route entry points.

### Editing a page

Open **Edit** to add content or select an existing block. On a keyboard, use Enter or Space to edit a focused block. Below 768 px the editor stacks the blocks in reading order without changing their desktop positions. An empty profile photo shows your initial without contacting an image provider. Use **Edit style** and **Apply** to confirm changes, or Escape to cancel.

### Backups and static exports

Use **Export as JSON** to back up an editable project. Importing the file creates a separate bento with fresh IDs and restores profile styling, links, background settings and block positions. Keep the backup private. If saving fails, download the current JSON before closing the tab. Free some space or restore browser storage access, then choose **Retry save**. If another tab changed or removed the saved project, **Save as copy** keeps your edits in a separate bento. A copy has a new site ID. Concurrent writes to browser storage are not transactional, so use one tab at a time for editing.

Opening a project from **My Bentos** reloads its latest saved version. If the project changed while the menu was open, deletion stops so you can review it first. Switching projects or editing the current one while a JSON file is being read cancels that import. Select the file again when you are ready.

Use UTF-8 for backup files. Import and **Raw JSON** both convert explicit version 1 grids to the nine-column layout, including tall blocks. Files without a grid version retain their existing coordinates.

Enter a whole number for followers, including zero, or clear the field to hide the count. Pasted counts such as `1,234` or `1 234` are accepted. Invalid entries leave the last count unchanged. Older backups containing a missing count saved as `null` can be restored.

The **Raw JSON** draft stays in the settings dialog while you switch tabs. **Apply Changes** keeps independent edits from other tabs in the dialog and asks before replacing conflicting fields. Lists such as blocks and social accounts are compared as a whole. **Reload current settings** discards your JSON edits after confirmation. Apply changes before leaving the editor. Closing the dialog cancels unfinished profile image reads.

In a social block, select **YouTube**, enter your channel ID (24 characters starting with `UC`) and use **Fetch latest videos**. Changing the ID removes videos cached for the previous channel. Closing the editor cancels a pending refresh or image read. Delayed results cannot replace a newer title or another project's blocks.

Use **Deploy** to download a public site. Choose the target, unzip the archive and follow its `DEPLOY.md`. The archive contains only the generated site and deployment files. Uploaded images travel with the page. External image URLs, social icons, maps and fresh YouTube data still require a connection. Local previews and pages opened directly from disk do not send analytics events.

See [Analytics](ANALYTICS.md) for the optional local setup and dashboard.

### Local checks

With Node.js 20.19+ or 22.12+ and installed dependencies, run the following commands at the repository root.

```bash
npm run typecheck
npm test
npm run build
npm run check:build
```

The tests simulate full storage and edits from another tab, exercise grids with sparse or overlapping blocks, unpack all six deployment formats and simulate analytics events without contacting Supabase.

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
