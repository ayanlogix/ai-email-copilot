# AI Email Copilot (Ayanlogix Analyzer Suite)

An AI-powered Chrome Extension that analyzes page content (webpages, articles, email threads) and drafts context-aware replies in a premium dark-themed ("Electric Cobalt") interface.

## Features
- **Page Insights**: Summarizes webpage content, articles, or discussions using an extractive offline summarizer.
- **Smart Email Drafts**: Automatically detects email threads on the page and drafts context-aware replies. Allows selecting the tone (Professional, Casual, Assertive, Friendly, Urgent) and automatically regenerates responses.
- **Manual Input**: Input custom text to analyze or draft replies for pages where the extension cannot scrape content (like local or restricted browser pages).
- **Electric Cobalt Theme**: Premium, modern dark theme with custom scrollbars and a responsive layout.
- **API Key Customization**: Securely save your OpenAI API key in the settings drawer.

## Local Installation (Free)
Since this extension is not published to the Chrome Web Store, you can install it manually in developer mode:

1. Download or clone this repository to your local computer.
2. Open Google Chrome and go to `chrome://extensions/`.
3. In the top-right corner, toggle **Developer mode** to **ON**.
4. In the top-left corner, click **Load unpacked**.
5. Select the folder containing these files.
6. The extension icon will now appear in your browser's extension list. Pin it for quick access!

## File Structure
- `manifest.json`: Extension metadata, permissions, and configuration.
- `popup.html`: The UI layout of the extension popup.
- `popup.css`: Styling for the premium Electric Cobalt dark theme.
- `popup.js`: Extension logic, DOM binding, scraper filter, and API integration.
- `icon.png`: Brand logo.
