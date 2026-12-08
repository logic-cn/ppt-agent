export const en = {
  "app.name": "PPT Agent",
  "errorBoundary.title": "Something went wrong",
  "errorBoundary.message":
    "The interface hit an unexpected error. Your projects are saved locally — reload to continue.",
  "errorBoundary.reload": "Reload",
  "common.cancel": "Cancel",
  "common.confirm": "Confirm",
  "common.save": "Save",
  "common.saving": "Saving…",
  "common.saved": "Saved",
  "common.close": "Close",
  "common.retry": "Retry",
  "common.copy": "Copy",
  "common.delete": "Delete",
  "common.loading": "Loading…",
  "common.loaded": "Loaded",
  "common.error": "Error",
  "common.warning": "Warning",
  "common.success": "Success",
  "common.info": "Info",
  "common.exportPpt": "Export PPT",
  "common.exporting": "Exporting…",
  "common.settings": "Settings",
  "common.language": "Language",
  "common.theme": "Theme",
  "common.generating": "Generating…",
  "common.empty": "No content",
  "common.redrawSync": "Redraw Sync",
  "common.more": "More",
  "common.notifications": "Notifications",
  "editor.pageOf": "Page {n} of {total}",
  "editor.backHome": "Back to home",

  "settings.secretStoreWarning":
    "Failed to write the key to secure storage. The key you just entered may not have been saved. Please retry or check keychain permissions:",
  "settings.general": "General",
  "settings.themeLight": "Light",
  "settings.themeDark": "Dark",
  "settings.themeSystem": "System",
  "settings.modelSection": "Model Settings",
  "settings.currentModel": "Current default model",
  "settings.missingApiKey": "Missing API Key",
  "settings.inUse": "In use",
  "settings.useModel": "Use",
  "settings.addCustomModel": "Add custom model",
  "settings.removeCustomModel": "Remove custom model",
  "settings.removeCustomConfirm":
    "Remove this custom model? Its API key will also be cleared.",
  "settings.customNamePlaceholder": "Name (e.g. Moonshot)",
  "settings.customBaseUrlPlaceholder": "https://api.example.com/v1",
  "settings.customModelPlaceholder": "Model name (e.g. moonshot-v1-32k)",
  "settings.modelName": "Model",
  "settings.pexelsKey": "Pexels API Key (optional, for web image search)",
  "settings.researchSection": "Web Research (topic supplements)",
  "settings.researchHelp":
    "Before generating from a topic, search the web via Tavily and feed the results as source material. Get a free key at tavily.com.",
  "settings.researchEnable": "Enable web research",
  "settings.tavilyKey": "Tavily API Key",
  "settings.pexelsKeyPlaceholder":
    "Free key at pexels.com/api — Openverse works without one",

  "model.title": "Built-in Local Model",
  "model.help":
    "Runs fully offline on your machine — no API key needed. Download once; generation never touches the network afterwards.",
  "model.tier": "Model tier",
  "model.tierStandard": "MiniCPM5-2B · Recommended (~1.46 GB, needs 8 GB RAM)",
  "model.tierLight": "MiniCPM5-1B · Fast (~0.64 GB, for low-end machines)",
  "model.absent": "Not downloaded",
  "model.cancelDownload": "Stop download",
  "model.downloading": "Downloading… {percent}%",
  "model.downloadingIndeterminate": "Downloading…",
  "model.verifying": "Verifying integrity…",
  "model.downloaded": "Downloaded, not loaded",
  "model.loading": "Loading into memory…",
  "model.loaded": "Ready",
  "model.error": "Error: {message}",
  "model.unsupported": "The local model is available in the desktop app only",
  "model.download": "Download model",
  "model.load": "Load model",
  "model.unload": "Unload (free memory)",
  "model.delete": "Delete model file",
  "model.deleteConfirm":
    "Delete the local model file? You will need to download it again.",
  "model.readyChip": "Local model is ready",
  "model.gateTitle": "Download the local model to get started",
  "model.gateDesc":
    "About {size} once; fully offline afterwards. You can also connect an external LLM instead.",
  "model.gateSwitch": "Use an external LLM instead",
  "model.switchToLight": "Switch to Lite (~0.64 GB)",
  "model.switchToStandard": "Switch to Standard (~1.45 GB)",
  "model.attributions":
    "Local model: MiniCPM5 (OpenBMB, Apache-2.0); inference engine: llama.cpp (MIT).",

  "settings.aboutSection": "About & Updates",
  "settings.appVersion": "Current version",
  "settings.modelCredits":
    "Built-in on-device model MiniCPM5 (Apache-2.0, © OpenBMB) · inference engine llama.cpp (MIT). After a model download, the full license notice is saved next to the model file.",
  "settings.checkUpdate": "Check for updates",
  "settings.checkingUpdate": "Checking for updates…",
  "settings.upToDate": "You are on the latest version",
  "settings.updateAvailable": "New version {version} available",
  "settings.installUpdate": "Download & install",
  "settings.exportDiagnostics": "Export diagnostics",
  "settings.exportDiagnosticsHint":
    "Collects version, system info and recent logs (auto-redacted, no API keys) for bug reports.",
  "settings.exportDiagnosticsSuccess": "Diagnostics saved to {path}",
  "settings.exportDiagnosticsFailed": "Failed to export diagnostics: {message}",
  "settings.installingUpdate": "Downloading {percent}%",
  "settings.updateInstalled": "Update installed — restart the app to apply",
  "settings.updateFoundTitle": "Version {version} is available",
  "settings.updateFoundMessage":
    "Install it from Settings → General → About & Updates; a restart is required afterwards.",
  "settings.updateUnsupported":
    "Auto-update is available in the desktop app only",
  "settings.updateFailed": "Update check failed: {message}",

  "home.slideCountSummary": "{slidesCount} pages",
  "home.startCreating": "Start Creating",
  "home.newBlankDeck": "New Blank Deck",
  "home.generateFromTopic": "Generate from a topic",
  "home.importDocument": "Import Document",
  "home.pickStyleHint": "Pick a polished style as your starting point",
  "home.recentProjects": "Recent Projects",
  "home.quickStart": "Quick Start",
  "home.stepFillTopic": "Fill in the topic",
  "home.stepFillTopicDesc":
    'Click "New Blank Deck" → enter a PPT topic in the AI panel on the right',
  "home.stepAdjustOutline": "Adjust the outline",
  "home.stepAdjustOutlineDesc":
    "Drag to reorder on the left, edit titles, and switch page layouts",
  "home.stepExportDesc":
    'After previewing, click "Export PPT" to download the .pptx file',
  "home.apiKeyHint":
    "💡 Ready to use: the built-in on-device model needs no API key — it downloads automatically on first generation. Want a stronger model? Connect an external one in Settings.",
  "home.firstRunReady":
    "✅ On-device model ready ({model}) — generate right away, fully offline.",
  "home.firstRunDownload":
    "📥 First generation downloads the on-device model {model} ({size}); afterwards it works fully offline. Inference runs on your local CPU, so a 10-page deck typically takes a few minutes to a quarter of an hour depending on your machine.",
  "home.deleteProject": "Delete Project",
  "home.deleteProjectConfirm":
    "Are you sure you want to delete this project? This action cannot be undone.",
  "home.importProject": "Import project JSON",
  "home.importingProject": "Importing…",
  "home.importProjectSuccess": "Project imported",
  "home.importProjectSuccessMessage": 'Created "{title}"',
  "home.importProjectFailed": "Failed to import project",
  "home.importWarningsTitle": "Project repaired",
  "home.importWarningsMessage": "Repaired {n} compatibility issue(s)",
  "home.importedSuffix": " (imported)",
  "home.exportProject": "Export project JSON",
  "home.exportProjectSuccess": "Project exported",
  "home.exportProjectSuccessMessage": '"{title}" saved as JSON',
  "home.exportProjectFailed": "Failed to export project",
  "home.projectJsonLabel": "PPT Agent project",

  "preset.library": "Sample Library",
  "preset.enterTopic": "Enter Topic",
  "preset.back": "Back",
  "preset.enterTopicPrompt":
    "Style skeleton selected. Enter your topic and a tailored outline will be generated based on this style.",
  "preset.topicPlaceholder": "Enter a topic, e.g. Q3 business review",
  "preset.generateOutline": "Generate Outline",
  "preset.generateError": "Generation failed, please try again",
  "preset.pageCount": "{count} pages",
  "preset.audience": "For {audience}",
  "preset.audienceHint": "Target audience: {audience}",
  "preset.quarterly-review.name": "Quarterly Business Review",
  "preset.quarterly-review.desc":
    "A management-facing quarterly review covering performance, highlights and gaps, and next-quarter plans.",
  "preset.quarterly-review.audience": "Management",
  "preset.product-launch.name": "Product Launch",
  "preset.product-launch.desc":
    "A launch presentation for market and users, highlighting product value and competitiveness.",
  "preset.product-launch.audience": "Market and users",
  "preset.market-analysis.name": "Market Analysis Report",
  "preset.market-analysis.desc":
    "In-depth market research covering industry trends, competitive landscape, and growth opportunities.",
  "preset.market-analysis.audience": "Decision makers",
  "preset.training-material.name": "Training Deck",
  "preset.training-material.desc":
    "Training material for learners with a clear, progressive structure.",
  "preset.training-material.audience": "Learners",
  "preset.business-plan.name": "Fundraising Business Plan",
  "preset.business-plan.desc":
    "An investor-facing business plan showing the business model, market size, and growth potential.",
  "preset.business-plan.audience": "Investors",
  "preset.competitor-analysis.name": "Competitor Analysis",
  "preset.competitor-analysis.desc":
    "An in-depth comparison of key competitors to identify differentiation and competitive strategy.",
  "preset.competitor-analysis.audience": "Product and strategy teams",
  "preset.project-proposal.name": "Project Proposal",
  "preset.project-proposal.desc":
    "A management-facing proposal that clarifies goals, value, resources, and risks.",
  "preset.project-proposal.audience": "Review committee",
  "preset.annual-plan.name": "Annual Plan",
  "preset.annual-plan.desc":
    "Annual strategy breakdown aligning goals, initiatives, resources, and safeguards.",
  "preset.annual-plan.audience": "Management and all staff",
  "preset.quarterly-pyramid-swiss.name":
    "Quarterly Review · Conclusion First · Swiss Minimal",
  "preset.product-narrative-darktech.name":
    "Product Story · Narrative Tension · Dark Tech",
  "preset.training-instructional-soft.name":
    "New-Hire Training · Instructional · Soft Rounded",
  "preset.briefing-editorial-orange.name":
    "Market Weekly · Neutral Briefing · Editorial",
  "preset.architecture-pyramid-blueprint.name":
    "Architecture Review · Conclusion First · Blueprint",
  "preset.launch-showcase-glass.name":
    "Product Launch · Showcase Minimal · Glassmorphism",
  "preset.guide-instructional-swiss.name":
    "How-To Guide · Instructional · Swiss Minimal",

  "editor.projectNotFound": "Project not found",
  "editor.projectNotFoundMessage":
    "The project you tried to load does not exist. A new project will be created instead.",
  "editor.pagesStaleTitle": "Some pages have changed",
  "editor.pagesStaleMessage":
    '{n} page(s) were edited but not re-rendered. The export will contain outdated visuals; consider clicking "Sync stale pages" first.',
  "editor.syncStale": "Sync stale pages ({n})",
  "editor.syncingStale": "Syncing…",
  "editor.syncStaleJob": "Sync stale pages",
  "editor.syncStaleProgress": "Syncing page {current}/{total}",
  "editor.syncStaleDone": "Stale pages synced",
  "editor.syncStaleDoneMessage": "Updated visuals for {n} page(s)",
  "editor.syncStalePartial": "Synced {ok} page(s), {fail} failed",
  "editor.syncStaleFailed": "Failed to sync stale pages",
  "editor.annotating": "AI editing element",
  "editor.annotateApplied": "Element updated",
  "editor.annotateFailed": "AI element edit failed",
  "editor.exportJob": 'Export "{title}"',
  "editor.exportSuccess": "Export succeeded",
  "editor.exportDownloaded": "File downloaded to your device",
  "editor.exportSaved": "{n} page(s) saved",
  "editor.exportFailed": "Export failed",
  "editor.untitled": "Untitled project",
  "editor.pageCount": "{n} page(s)",
  "editor.activeJobsCount": "{n} task(s)",
  "editor.failedJobsCount": "{n} failed task(s)",
  "editor.outlinePanel": "Outline panel",
  "editor.aiPanel": "AI panel",
  "editor.deleteProject": "Delete project",
  "editor.design": "Design",
  "editor.import": "Import",
  "editor.presentTooltip": "Present (F5)",
  "editor.present": "Present",
  "editor.qualityBlockExport":
    "Serious quality issues exist. Fix them before exporting.",
  "editor.qualityNotMet": "Quality not met",
  "editor.exportAnywayTitle": "Export anyway?",
  "editor.exportAnywayMessage":
    "This deck has {n} serious quality issue(s). The exported file may need manual touch-ups in PowerPoint.",
  "editor.exportAnywayConfirm": "Export anyway",
  "editor.structureHint": "Structure hint: {issues} (export allowed)",
  "editor.taskList": "Task list",
  "editor.clearCompleted": "Clear completed",
  "editor.statusRunning": "In progress",
  "editor.statusFailed": "Failed",
  "editor.statusSucceeded": "Completed",
  "editor.copyError": "Copy error",
  "editor.retryJob": "Re-run this task with the same input",
  "editor.expandOutline": "Expand outline",
  "preview.textContent": "Text",
  "preview.fontSize": "Font size (px)",
  "preview.fill": "Fill color",
  "preview.nudgeHint":
    "Drag to move · Arrow keys nudge (Shift ×10) · Right-click to pick overlapping elements · Esc to deselect",
  "preview.editMode": "Edit on canvas",
  "preview.exitEditMode": "Exit editing",
  "preview.aiEditPlaceholder": "Describe how to change this element…",
  "preview.aiEditSubmit": "AI edit this element",
  "preview.prevPage": "Previous",
  "preview.nextPage": "Next",
  "preview.staleBadge": "Content edited — preview shows the old version",
  "preview.thanks": "Thank you",
  "preview.imagePlaceholder": "Image placeholder",
  "chat.stopGenerating": "Stop generating",
  "editor.previewPlaceholder":
    "The preview will appear here once an outline is generated",
  "editor.loadFailedFuture":
    "This project was created by a newer version of the app (data version {version}). Please upgrade to open it — the project file itself is intact.",
  "editor.loadFailedCorrupted":
    "This project file could not be parsed and may be corrupted. The file is still in the app data directory and has not been deleted.",
  "editor.expandAiPanel": "Expand AI panel",
  "editor.deleteConfirmMessage":
    'Are you sure you want to delete "{title}"? This action cannot be undone.',

  "chat.welcome":
    "Hi! I can help you generate a PPT outline and edit content. What topic do you want your PPT on?",
  "chat.applyFailed": "Failed to apply changes: {error}",
  "chat.applied": "Changes applied: {changes}",
  "chat.autoFixedSome": "Some fixable issues have been auto-fixed, ",
  "chat.hardIssuesRemain":
    "There are still {count} serious issue(s) that need manual handling, and export is blocked: {issues}",
  "chat.autoFixedAll": "Fixable issues have been auto-fixed.",
  "chat.noAutoFix": "No auto-fixable issues found.",
  "chat.researching": "Searching the web for source material…",
  "chat.researchDone":
    "Found {n} web source(s); using them as source material.",
  "chat.researchFailed": "Web research failed, continuing without it: {error}",
  "chat.generatingOutline": "Generating outline, please wait…",
  "chat.generateOutline": "Generate outline",
  "chat.firstPageGateFailed": "First-page style check failed: {issues}",
  "chat.outlineGenerated":
    "Generated a {count}-page outline! You can:\n1. Drag to reorder in the left outline panel\n2. Click each page to expand and edit title and layout\n3. Tell me what else to adjust",
  "chat.analyzing": "Analyzing your request…",
  "chat.apply": "Apply changes",
  "chat.localFallbackHandled": "Handled with local rules",
  "chat.localFallbackNote": "(Handled with local rules, no AI call)",
  "chat.noChangesNeeded":
    "Based on your request, there's nothing to change right now.",
  "chat.detectedOps": "Detected {count} operation(s): {title}",
  "chat.highRiskWarning":
    "⚠️ **Contains high-risk operations** (delete/replace/merge pages). Please confirm before applying.",
  "chat.emptyDeck":
    "There's no PPT outline yet. Tell me the topic you want, and I'll generate it for you.",
  "chat.errorWithApiKey":
    "Something went wrong: {error}. Please check that the API Key in Settings is configured correctly.",
  "chat.unknownError": "Unknown error",
  "errorSuggest.apiKey": "Check that your API Key is correct in Settings.",
  "errorSuggest.rateLimit":
    "Too many requests — wait a moment or switch models.",
  "errorSuggest.timeout":
    "Model responded too slowly — retry, pick a faster model, or reduce the page count.",
  "errorSuggest.network":
    "Network issue — check your connection, proxy, or Base URL.",
  "errorSuggest.model": "Model not available — pick another model in Settings.",
  "chat.generateFromTemplateJob": "Generate from template: {name}",
  "chat.regeneratedFromTemplate":
    'Regenerated a {count}-page outline from template "{name}"!',
  "chat.templateFailed": "Template generation failed: {error}",
  "chat.assistantTitle": "AI Assistant",
  "chat.useTemplate": "Generate from template",
  "chat.template": "Template",
  "chat.firstPageCheck": "First-page style check",
  "chat.regenerateFirstPage": "Regenerate first page",
  "chat.continueAfterAdjust": "Continue after adjusting",
  "chat.copyMessage": "Copy message",
  "chat.highRisk": "High-risk operation",
  "chat.thinking": "Thinking…",
  "chat.generatingPlanning": "Planning page structure… {elapsed} elapsed",
  "chat.generatingProgress":
    "{done}/{total} pages generated · {elapsed} elapsed",
  "chat.liveOutput": "Local model live output",
  "chat.suggestionAiIndustry": "Generate a PPT about the AI industry",
  "chat.suggestionQ3Report": "Q3 business report",
  "chat.suggestionLaunch": "Product launch PPT",
  "chat.suggestionMarketAnalysis": "Market analysis report",
  "chat.inputPlaceholder":
    "Type a command, e.g., generate a Q3 business review report",

  "chat.genOptions": "Generation Settings",
  "chat.genOptionsShow": "Options",
  "chat.genOptionsHide": "Hide options",
  "chat.genOptionsScenario": "Scenario",
  "chat.genOptionsTone": "Tone",
  "chat.genOptionsDensity": "Density",
  "chat.genOptionsAudience": "Audience",
  "chat.genOptionsAudiencePlaceholder": "e.g. investors, new hires (optional)",
  "chat.genOptionsCoreMessage": "Core message",
  "chat.genOptionsCoreMessagePlaceholder":
    "One sentence the whole deck must land (optional)",
  "chat.genOptionsCharts": "Charts",
  "chat.genOptionsPageCount": "Pages",
  "chat.genOptionsPageCountPlaceholder": "Auto",
  "chat.genOptionsAuto": "Auto",
  "scenario.businessReview": "Business review",
  "scenario.pitch": "Pitch deck",
  "scenario.training": "Training",
  "scenario.marketAnalysis": "Market analysis",
  "scenario.proposal": "Proposal",
  "scenario.custom": "General",
  "tone.formal": "Formal",
  "tone.consulting": "Consulting",
  "tone.concise": "Concise",
  "tone.storytelling": "Storytelling",
  "density.low": "Low",
  "density.medium": "Medium",
  "density.high": "High",
  "charts.encourage": "Prefer charts",
  "charts.avoid": "Avoid charts",

  "import.jobImportTitle": 'Import "{title}"',
  "import.generatingOutline": "Generating outline…",
  "import.complete": "Import complete",
  "import.generatedPages": "Generated a {count}-page outline",
  "import.applyTitle": "Choose where to place the result",
  "import.applyAffected":
    "{count} pages generated. This deck already has {existing} pages — replacing will discard them.",
  "import.appendEnd": "Append to end",
  "import.replaceExisting": "Replace existing",
  "import.replaceConfirmTitle": "Replace existing pages?",
  "import.replaceConfirmMessage":
    "The current {count} pages will be replaced by the imported outline. This cannot be undone here.",
  "import.failed": "Import failed",
  "import.unsupportedFormat": "Unsupported file format",
  "import.unsupportedFormatMsg": "Only .pdf, .docx and .md files are supported",
  "import.parseFailed": "Parse failed",
  "import.urlUnreachable": "Cannot access this webpage",
  "import.urlUnreachableMsg":
    "This may be due to CORS restrictions or a network issue. Try copying the content and pasting it into a Markdown file to import.",
  "import.strategyDirect": "Generate directly",
  "import.strategyChunk": "Generate after chunked summarization",
  "import.strategySelect": "Generate after selecting sections",
  "import.charCount": "{chars} characters · ~{tokens} tokens",
  "import.strategyAndPages":
    "Strategy: {strategy} · Recommended pages: {pages}",
  "import.selectSections": "Select sections to generate ({selected}/{total})",
  "import.charsShort": "{count} characters",
  "import.reselect": "Reselect",
  "import.generatePpt": "Generate PPT",
  "import.title": "Import document",
  "import.uploadFile": "Upload file",
  "import.webLink": "Web link",
  "import.uploadHint": "Click to upload a file",
  "import.uploadFormats":
    "Supports .pdf, .docx (Word) and .md (Markdown) formats",
  "import.urlNote":
    "Note: some sites may block access (CORS restrictions). We recommend importing via file.",
  "import.parseAndImport": "Parse and import",

  "design.mode": "Mode",
  "design.visualStyle": "Visual Style",
  "design.palette": "Color Palette",
  "design.colorPrimary": "Primary",
  "design.colorSecondary": "Secondary",
  "design.colorAccent": "Accent",
  "design.colorBackground": "Background",
  "design.colorSurface": "Surface",
  "design.colorText": "Text",
  "design.colorTextMuted": "Muted Text",
  "design.deletePalette": "Delete {name}",
  "design.newPalette": "+ New Palette",
  "design.paletteName": "Palette Name",
  "design.canvas": "Canvas format",
  "design.playback": "Playback Effects",
  "design.entranceAnimation":
    "Entrance animation (fade in per object, click to advance)",
  "transition.none": "None",
  "transition.fade": "Fade",
  "transition.push": "Push",
  "transition.wipe": "Wipe",
  "transition.cut": "Cut",
  "canvas.ppt-16-9": "PPT 16:9",
  "canvas.xhs-3-4": "Xiaohongshu 3:4",
  "canvas.square-1-1": "Square 1:1",

  "inspector.tabSlide": "Slide",
  "inspector.tabChart": "Chart",
  "inspector.tabImage": "Image",
  "inspector.tabNotes": "Notes",
  "inspector.generateContentJob": "Generate content: {title}",
  "inspector.batchGenerateJob": "Batch generate content ({count} pages)",
  "inspector.generatePage": "AI Generate This Page",
  "inspector.filling": "Filling…",
  "inspector.fillEmptyPages": "AI Fill All Empty Pages",
  "inspector.selectPage": "Select a page",
  "inspector.layoutCover": "Cover",
  "inspector.layoutSection": "Section",
  "inspector.layoutContent": "Content",
  "inspector.layoutTwoColumn": "Two Columns",
  "inspector.layoutChart": "Chart",
  "inspector.layoutImage": "Image",
  "inspector.layoutClosing": "Closing",
  "inspector.layoutCols2": "2 Columns",
  "inspector.layoutCols3": "3 Columns",
  "inspector.layoutCols4": "4 Columns",
  "inspector.layoutCols5": "5 Columns",
  "inspector.layoutCols6": "6 Columns",
  "inspector.title": "Title",
  "inspector.subtitle": "Subtitle",
  "inspector.layout": "Layout",
  "inspector.body": "Body",
  "inspector.bulletAdd": "Add bullet",
  "inspector.bulletAddSibling": "Insert bullet below",
  "inspector.bulletAddChild": "Add sub-bullet",
  "inspector.bulletIndent": "Indent (one level deeper)",
  "inspector.bulletOutdent": "Outdent (one level up)",
  "inspector.bulletDelete": "Delete bullet",
  "inspector.bulletPlaceholder": "Bullet text",
  "inspector.bulletText": "Bullet #{n}",
  "inspector.bulletsHint":
    "ℹ️ Editing bullets marks this page as stale — use “Redraw this page” to apply the change to the preview and the exported PPT.",
  "inspector.bullets": "Bullets ({count})",
  "inspector.chartBar": "Bar Chart",
  "inspector.chartPie": "Pie Chart",
  "inspector.chartLine": "Line Chart",
  "inspector.chartDoughnut": "Doughnut Chart",
  "inspector.chartSeedLabel": "Category",
  "inspector.chartEmpty": "This page has no chart.",
  "inspector.chartAdd": "Add Chart",
  "inspector.chartType": "Chart Type",
  "inspector.chartTitle": "Chart Title",
  "inspector.optional": "Optional",
  "inspector.chartData": "Data",
  "inspector.chartAddRow": "+ Add Row",
  "inspector.chartLabel": "Label",
  "inspector.chartDelete": "Delete Chart",
  "inspector.removeChartRow": "Remove data row",
  "inspector.chartNeedsRedraw":
    "This page has no chart area. Changes are saved; click “Sync page” below the preview to render the chart.",
  "inspector.imageFull": "Full",
  "inspector.imageRight": "Right",
  "inspector.imageBackground": "Background",
  "inspector.imageEmpty": "This page has no image.",
  "inspector.imageUrl": "Image URL",
  "inspector.imageAlt": "Alt Text",
  "inspector.imagePosition": "Position",
  "inspector.imageDeleteConfirm": "Delete image?",
  "inspector.imageDelete": "Delete Image",
  "inspector.imageSearch": "Search web images",
  "inspector.imageSearchJob": "Searching images: {query}",
  "inspector.imageSearchPlaceholder": "Search keywords, e.g. city skyline",
  "inspector.imageSearchEmpty": "No results found",
  "inspector.imageApplyFailed": "Failed to apply image: {error}",
  "inspector.imageUrlApply": "Apply URL",
  "inspector.imageUrlHint":
    "Supports http(s) or data: image URLs; external images are embedded into the page.",
  "inspector.imageUpload": "Upload local image",
  "inspector.imageUploading": "Processing…",
  "inspector.imageApplying": "Applying…",
  "inspector.imageEmbedded": "Image embedded in page (data URL)",
  "inspector.imageSvgHint":
    "SVG pages embed the image as a full-page background; position only applies to legacy pages without SVG.",
  "inspector.imageAltFallback": "Image",
  "inspector.imageUploadType": "Please choose an image file",
  "inspector.imageTooLarge": "Image exceeds 8 MB; choose another one",
  "inspector.imageEmbedFailed":
    "Page SVG is malformed; the image could not be embedded",
  "inspector.notesHint": "Speaker notes export to PPTX Speaker Notes.",
  "inspector.notesPlaceholder": "Type speaker notes…",

  "outline.title": "Outline",
  "outline.addSlide": "Add Slide",
  "outline.empty":
    "Enter a topic in the right-hand AI chat to generate an outline",
  "outline.pageTitle": "Page Title",
  "outline.listLabel": "Slide list",
  "outline.qHard": "Has critical quality issues",
  "outline.qSoft": "Has suggestions",
  "outline.moveUp": "Move up",
  "outline.moveDown": "Move down",
  "outline.dragHandle": "Reorder",
  "outline.deleteSlideConfirm": "Delete this slide?",

  "present.empty": "No slides",
  "present.notes": "Speaker Notes",
  "present.notesShortcut": "Notes (N)",
  "present.exitShortcut": "Exit (Esc)",

  "quality.hard": "Critical",
  "quality.soft": "Tip",
  "quality.visualReview": "Visual review (AI sees and fixes)",
  "quality.visualReviewing": "Reviewing pages…",
  "chat.visualReviewJob": "Visual review",
  "chat.visualReviewProgress": "Reviewing page {n}/{total}…",
  "chat.visualReviewDone":
    "Visual review finished: {total} page(s) checked, {fixed} redrawn.",
  "chat.visualReviewFailed":
    "Visual review failed: {error}. Your model may not support image input.",
  "quality.title": "Quality Check",
  "quality.hardCount": "Critical {count}",
  "quality.softCount": "Tip {count}",
  "quality.fixing": "Fixing…",
  "quality.autoFix": "Fix All ({count})",
  "quality.pageContext": "Page {index} “{title}”: ",
  "quality.svg.contractMissingRoot": "Missing <svg> root element",
  "quality.svg.contractMissingViewBox": "svg is missing viewBox",
  "quality.svg.contractBadViewBox":
    "viewBox must be “{required}”, got “{actual}”",
  "quality.svg.contractForbiddenElement": "Forbidden SVG element <{name}>",
  "quality.svg.contractUnsupportedElement": "Unsupported SVG element <{name}>",
  "quality.svg.contractUnsupportedAttribute":
    "Unsupported attribute {attr} (clip/mask/filter are not exported; use geometry instead)",
  "quality.svg.chartInvalidValue":
    "Invalid chart data: value must be a finite number",
  "quality.svg.chartNegativeValue":
    "Pie/doughnut chart data contains negative values",
  "quality.svg.contractExternalRef":
    "External resource reference is not allowed: {attr}=“{url}”",
  "quality.svg.textOutOfBounds":
    "Text out of bounds: x={x}, y={y}, estimated width={width} exceeds canvas width {canvasW}",
  "quality.svg.textBelowCanvas":
    "Text below canvas: y+height={bottom} ({lineCount} lines × {fontSize}px) > canvas height {canvasH}",
  "quality.svg.textSizeBudget":
    "Text size budget exceeded: estimated width {width} exceeds canvas width {canvasW}",
  "quality.svg.textRightOutsideSafe":
    "Text “{snippet}” reaches x={right}, past the safe area (canvas {canvasW} − margin {safe}): shorten or wrap it",
  "quality.svg.textLeftOutsideSafe":
    "Text “{snippet}” starts at x={left}, outside the safe area (< {limit})",
  "quality.svg.textBottomOutsideSafe":
    "Text “{snippet}” bottom at y={bottom}, past the lower safe area (canvas {canvasH} − {safe})",
  "quality.svg.textOverlap":
    "Text overlap: “{a}” and “{b}” bounding boxes overlap {overlapX}×{overlapY}px — adjust spacing or shorten",
  "quality.svg.elementLeftOut": "Element out of bounds: left edge x={x} < 0",
  "quality.svg.elementTopOut": "Element out of bounds: top edge y={y} < 0",
  "quality.svg.elementRightOut":
    "Element past the right edge: x+width={right} > {canvasW}",
  "quality.svg.elementBottomOut":
    "Element past the bottom edge: y+height={bottom} > {canvasH}",
  "quality.svg.typographyOffAnchor":
    "Font size off anchor: {sizes}px is outside anchors {anchors} ±{tolerance}px ({count} places) — use the anchor sizes",
  "quality.svg.chartInvalidType":
    "Invalid chart type: data-chart-type=“{type}” (supported: {supported})",
  "quality.svg.chartMissingData":
    "Chart has no data: data-chart-data not provided ({type} charts cannot be exported)",
  "quality.svg.chartInvalidJson":
    "Invalid chart JSON: data-chart-data cannot be parsed ({type} charts cannot be exported)",
  "quality.svg.chartEmptyData":
    "Empty chart data: data-chart-data must be a non-empty array of label/value ({type} charts cannot be exported)",
  "quality.svg.chartMissingMarker":
    "Chart missing: this page calls for a {type} chart, but no data-chart-type marker appears in the SVG",
  "quality.svg.chartBarCountMismatch":
    "Bar geometry mismatch: drew {bars} bars but the data has {points} points — redraw",
  "quality.svg.chartBarRatioMismatch":
    "Bar geometry distorted: bar {index} height ratio {barPercent}% differs from value ratio {valuePercent}% by more than 12% — recompute the bar heights",
  "quality.svg.colorInvalidValue":
    "Invalid colour value: {attr}=“{value}” is not a palette HEX — only palette HEX, none and url(#gradient) are allowed; it renders black in preview and export",
  "quality.svg.contentMissingTitle":
    "Content missing: title “{title}” does not appear in the SVG text",
  "quality.svg.contentMissingBullet":
    "Content missing: bullet “{bullet}” does not appear in the SVG text",
  "quality.svg.contentMissingSnippet":
    "Content missing: key fragment “{snippet}” does not appear in the SVG text",
  "quality.svg.cohortColorOffLock":
    "Colour off-lock: used colours outside the design lock {colors} — only palette colours are allowed",
  "quality.svg.cohortFontOffLock":
    "Font off-lock: used {fonts} — only {allowed} are allowed",
  "quality.svg.shapeInvalidPreset":
    "Invalid preset shape: data-prst=“{id}” is not supported ({supported})",
  "quality.svg.iconUnknown":
    "Unknown icon: data-icon=“{id}” is not in the icon library ({supported})",
  "quality.svg.aestheticsBrandContrast":
    "Palette combination fails: token #{fg} text on #{bg} has contrast {ratio} < {min} — this is a deck-wide design issue, repainting page by page will not help; swap the text/background token in the design panel",
  "quality.svg.aestheticsLowContrast":
    "Contrast too low: text (#{fg}) on its background (#{bg}) has contrast {ratio} < {min} — pick a stronger pair from the palette, add a background/surface scrim, or raise the font size to ≥26px",
  "quality.svg.aestheticsAccentArea":
    "Accent colour covers {percent}% of the canvas, above the 10% cap of the 60-30-10 rule — accent is for highlights only, use background/surface for large areas",
  "quality.svg.aestheticsMissingBackground":
    "Page has no large background fill (background {background} covers <40%) — the page looks unanchored",
  "quality.svg.aestheticsShadowOpacity":
    "Shadow opacity flood-opacity={value} is outside the 0.03–0.12 range — too heavy, lighten it",
  "quality.svg.aestheticsPaletteContrast":
    "Palette token combination “{fgToken} {fg}” on “{bgToken} {bg}” has contrast {ratio} < 4.5 — every page using it looks washed out; darken the text or brighten the background in the design panel",
  "quality.svg.balanceBottomGap":
    "Layout imbalance: the bottom {percent}% is empty and all content is piled in the upper half — increase spacing or move the visual centre down",
  "quality.svg.balanceLeftAlignment":
    "Left-edge fragmentation: {count} different left edges ({lefts}px) — snap the text to one column x (e.g. margin 40)",
  "quality.svg.rhythmCjkLetterSpacing":
    "CJK letter spacing too large: letter-spacing={spacing} is {percent}% of font size {fontSize} (>5%) — Chinese needs no letter spacing, remove it",
  "quality.svg.rhythmLeftDrift":
    "Left-edge drift: same-size text “{a}” and “{b}” differ by {delta}px (≥4 and ≤24) — they look like one column but are not aligned; snap them to the same x",
  "quality.svg.rhythmGridSpacing":
    "Uneven card spacing: {count} cards in the same row differ by {percent}% — distribute the x spacing evenly",
  "quality.deck.missingCover":
    "The first page is not a cover layout, or its title is empty",
  "quality.deck.missingClosing": "The last page is not a closing layout",
  "quality.deck.emptyTitle": "Page {page} has an empty title",
  "quality.deck.fallbackRender":
    "Page {page} has no design-truth SVG and fell back to compatibility rendering: {detail}. Redraw the page to restore fully editable native export.",
  "quality.deck.duplicateTitle":
    "Title “{title}” is duplicated on another page",
  "quality.deck.tooManyBullets":
    "Page “{title}” has more than 7 top-level bullets ({count} in total)",
  "quality.deck.emptyChart": "Page “{title}” has a chart with no data",
  "quality.deck.missingImage":
    "Page “{title}” uses an image layout but has no image",
  "quality.deck.twoColumnIncomplete":
    "Page “{title}” uses a two-column layout but has fewer than two columns",
  "quality.deck.genericTitle":
    "Page “{title}” has a vague title — add a subtitle or a more specific title",
  "quality.deck.chartUnverified":
    "Page “{title}” shows chart values {values} that were not found in the source material — check whether they were fabricated",
  "quality.deck.chartSampleData":
    "This deck has {count} chart pages whose values are AI-generated sample data (no source material to verify against) — double-check numbers before presenting",
  "quality.deck.notesMissing":
    "{count} pages are missing speaker notes — notes are written to the PPTX notes pane to help you present",
  "quality.deck.pageCountMismatch":
    "Expected {expected} pages, got {actual} (off by {diff})",
  "quality.deck.templateNeedsChart":
    "This template requires at least one chart page",
  "quality.deck.pyramidTitle":
    "Conclusion-first mode requires the first-page title to be a conclusion",

  "redraw.failed": "Slide redraw failed",
  "redraw.redrawing": "Redrawing…",
  "redraw.sync": "Redraw Sync",
  "redraw.page": "Redraw Page",

  "job.unknownError": "Unknown error",
  "job.cancelled": "Task cancelled",
  "job.networkError": "Network error: {raw}",
  "job.parseError": "Result parse failed: {raw}",
  "job.modelError": "Model call failed: {raw}",

  "mode.pyramid": "Conclusion First",
  "mode.pyramid.bestFor": "Decision-making / analysis / reporting",
  "mode.narrative": "Story Arc",
  "mode.narrative.bestFor": "Pitch / case study / brand",
  "mode.instructional": "Instructional",
  "mode.instructional.bestFor": "Training / tutorial / education",
  "mode.showcase": "Visual Impact",
  "mode.showcase.bestFor": "Launch / brand showcase",
  "mode.briefing": "Briefing",
  "mode.briefing.bestFor": "Weekly report / status / reference",
  "mode.custom": "Custom",
  "mode.custom.bestFor": "Mixed intent",

  "style.swiss-minimal": "Swiss Minimal",
  "style.swiss-minimal.character":
    "Strict grid, sharp geometry, zero ornament, aggressive whitespace; zero corner radius; no gradients or shadows; contrasted weights (900/300) rather than font contrast; the primary color occupies only a tiny area.",
  "style.dark-tech": "Dark Tech",
  "style.dark-tech.character":
    "Dark canvas, glowing accent, geometric precision; small corner radius (≤4); subtle glow without abusing shadows; data-dense with lines and grids.",
  "style.soft-rounded": "Soft Rounded",
  "style.soft-rounded.character":
    "Rounded cards (≥12), light shadow, approachable; moderate whitespace; fits product/SaaS/training.",
  "style.editorial": "Editorial",
  "style.editorial.character":
    "Magazine hierarchy, columns and rules, serif/sans mix; strong rhythm; restrained whitespace.",
  "style.blueprint": "Blueprint",
  "style.blueprint.character":
    "Schematic lines on dark paper, isometric diagrams, annotations; geometric precision; fits technology/architecture.",
  "style.glassmorphism": "Glassmorphism",
  "style.glassmorphism.character":
    "Translucent glass panels, gradient light, floating depth; large corner radius (≥16); fits modern SaaS/launch.",
  "style.magazine-bold": "Magazine Bold",
  "style.magazine-bold.character":
    "Oversized headline dominates the canvas, extreme weight contrast, flat color blocks; type IS the graphic, minimal decoration.",
  "style.ink-wash": "Ink Wash",
  "style.ink-wash.character":
    "Rice-paper background, ink-tone text, whitespace as composition; hairline separators, one cinnabar seal accent; serif titles, airy rhythm.",
  "style.pastel-soft": "Pastel Soft",
  "style.pastel-soft.character":
    "Low-saturation pastels, big rounded (≥20) soft cards, no hard shadows; generous spacing, friendly tone for explainers/training.",
  "style.data-dense": "Data Dense",
  "style.data-dense.character":
    "Density first: multi-column small type, thin grid tables, footnote-level sources; decoration yields to data alignment and scales.",
  "style.nature-calm": "Nature Calm",
  "style.nature-calm.character":
    "Sage-green naturals, gentle sectioning, generous whitespace; low-contrast and easy on the eyes for long-form readouts.",
  "style.mono-luxury": "Mono Luxury",
  "style.mono-luxury.character":
    "Near black-and-white grayscale, hairlines with vast whitespace, wide letter spacing; restrained and cold, for brand/launch contexts.",

  "palette.business-blue": "Business Blue",
  "palette.minimal-white": "Minimal White",
  "palette.tech-purple": "Tech Purple",
  "palette.vibrant-orange": "Vibrant Orange",
  "palette.magazine-crimson": "Magazine Crimson",
  "palette.ink-xuan": "Ink on Xuan Paper",
  "palette.pastel-dream": "Pastel Dream",
  "palette.consulting-navy": "Consulting Navy",
  "palette.nature-sage": "Nature Sage",
  "palette.mono-noir": "Mono Noir",
  "palette.teal-deep": "Deep Teal",
  "palette.sunset-warm": "Sunset Warm",

  // ---- Deck Patch summaries & apply reports (services-layer user-facing strings) ----
  "patch.setTitle": "Set title to “{title}”",
  "patch.insertSlide": "Insert new slide “{title}” (position: {position})",
  "patch.deleteSlide": "Delete slide",
  "patch.moveSlide": "Move slide to position {position}",
  "patch.updateSlide": "Update slide",
  "patch.replaceSlide": "Replace slide with “{title}”",
  "patch.splitSlide": "Split into {count} slides",
  "patch.mergeSlides": "Merge {count} slides into “{title}”",
  "patch.changesInsert": "{count} inserted",
  "patch.changesDelete": "{count} deleted",
  "patch.changesMove": "{count} moved",
  "patch.changesUpdate": "{count} updated",
  "patch.changesSplit": "{count} splits",
  "patch.changesMerge": "{count} merges",
  "patch.operationsCount": "{count} operations",
  "chat.patchRecompute": "Recompute against current version",
  "chat.patchRecomputeJob": "Recomputing suggestions",
  "chat.patchRecomputeUnavailable":
    "Cannot recompute: the original request for this suggestion is missing, or there is no open project to edit.",
  "chat.patchRecomputeFailed": "Recompute failed: {reason}. Try again later.",
  "chat.patchStaleHint":
    "This suggestion was generated against an older version; applying it as-is may overwrite your recent edits.",
  "chat.patchStaleBlock":
    "The project has been edited since this suggestion was generated. To protect your edits, this batch (which overwrites whole slides) was not applied — use “Recompute against current version” instead.",
  "patch.noChanges": "No changes.",
  "patch.applied.setTitle": "Title changed to “{title}”",
  "patch.applied.insertSlide": "Inserted “{title}” after slide {position}",
  "patch.applied.deleteSlideTitle": "Delete slide",
  "patch.applied.deleteSlide": "Deleted slide {position} “{title}”",
  "patch.applied.moveSlide": "Moved “{title}” from slide {from} to slide {to}",
  "patch.applied.updateSlide": "Updated slide {position} “{title}”",
  "patch.applied.replaceSlide": "Replaced slide {position} with “{title}”",
  "patch.applied.splitSlide": "Split slide {position} into {count} slides",
  "patch.applied.mergeSlides": "Merged {count} slides into “{title}”",
  "patch.warn.slideNotFound":
    "Patch #{index}: slideId “{slideId}” not found, the whole batch was cancelled",
  "patch.warn.destructive":
    "Patch #{index} ({op}) is a destructive operation and requires user confirmation",
  "patch.warn.indexOutOfRange":
    "Patch #{index} index out of range, appended to the end",
  "patch.warn.mergeNeedsTwo":
    "Patch #{index}: merge requires at least 2 valid slideIds, the whole batch was cancelled",

  // ---- Generic generation strings (deck fallback title / redraw intent / timeout) ----
  "gen.fallbackPageTitle": "{deckTitle} (Page {page})",
  "gen.redrawIntent": "Redraw this page",
  "gen.pageTimeout": "Page {page} generation timed out ({seconds}s), skipped",
  // Per-page failure isolation (P0-7): a failed page must not abort the deck,
  // but the user still has to see it.
  "gen.pageFailed":
    "Page {page} failed to generate. Existing content was kept — you can redraw it later.",
  "gen.pagesFailed":
    "{count} pages (page {pages}) failed to generate. Existing content was kept — you can redraw them individually later.",
  "gen.pagesFailedTitle": "Some pages were not generated",

  // ---- Importer user-facing strings ----
  "import.warnUnsupportedProtocol": "Unsupported protocol: {protocol}",
  "import.warnPrivateAddress": "Private network addresses are not allowed",
  "import.warnFetchFailed": "Failed to fetch URL ({status})",
  "import.warnAntiCrawl":
    "This page is protected by anti-crawl verification and cannot be fetched. Please copy the content manually and paste it to import.",
  "import.warnPdfTooLarge":
    "PDF file too large ({size} MB), over the {limit} MB limit",
  "import.warnDocxTooLarge":
    "Word file too large ({size} MB), over the {limit} MB limit",
  "import.warnScannedPdf":
    "No text extracted from page 1; it may be a scanned document (images only)",
  "import.errorScannedPdf":
    "This is a scanned PDF ({pages} pages) with no text layer, so no outline can be generated. Run OCR first, or provide a Word / Markdown version.",
  "import.warnNoSections":
    "No section structure detected; the full text will be used",

  // ---- LLM adapter errors ----
  "llm.requestFailed": "LLM API request failed ({status}): {detail}",
  "llm.streamFailed": "LLM streaming request failed ({status}): {detail}",
  "llm.truncated":
    "Output of model “{model}” was truncated at the max_tokens limit (finish_reason=length). Increase the max output tokens in Settings, or lower the information density / page count and retry.",
  "llm.noApiKey":
    "Provider “{label}” has no API key configured. Please set it in Settings.",
  "llm.retryFailed": "LLM request failed after retries",
  "llm.streamRetryFailed": "LLM streaming request failed after retries",
} as const;

export type TranslationKey = keyof typeof en;
