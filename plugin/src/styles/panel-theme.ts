import tokens from './tokens.css';
import panel from './panel.css';
import controls from './controls.css';
import modal from './modal.css';
import header from './header.css';
import sidebar from './sidebar.css';
import transcript from './transcript.css';
import markdown from './markdown.css';
import activity from './activity.css';
import approvals from './approvals.css';
import inbox from './inbox.css';
import composer from './composer.css';
import menus from './menus.css';
import continueMode from './continue.css';
import contextPicker from './context-picker.css';
import modelControls from './model-controls.css';
import chatOptions from './chat-options.css';
import instructions from './instructions.css';
import tabs from './tabs.css';
import settingsPage from './settings-page.css';
import privacySettings from './privacy-settings.css';
import workspace from './workspace.css';
import messages from './messages.css';
import runCard from './run-card.css';
import changeCard from './change-card.css';
import suggestions from './suggestions.css';
import prompt from './prompt.css';
import engineDialog from './engine-dialog.css';
import orchestratorService from './orchestrator-service.css';
import cancellation from './cancellation.css';
import palette from './palette.css';
import chrome from './chrome.css';
import conversation from './conversation.css';
import workDetails from './work-details.css';
import review from './review.css';
import promptSurface from './prompt-surface.css';
import attachments from './attachments.css';
import timing from './timing.css';
import contentReview from './content-review.css';
import activityReceipt from './activity-receipt.css';
import folding from './folding.css';
import modelSettings from './model-settings.css';
import turnInspector from './turn-inspector.css';
import contextPopover from './context-popover.css';
import modelDescription from './model-description.css';
import webSearch from './web-search.css';
import searchSettings from './search-settings.css';
import apiKeys from './api-keys.css';
import mcpServers from './mcp-servers.css';
import connectedApps from './connected-apps.css';
import systemPrompt from './system-prompt.css';
import dictation from './dictation.css';
import helperApp from './helper-app.css';
import skills from './skills.css';
import pinned from './pinned.css';
import projects from './projects.css';
import jobs from './jobs.css';
import errorReport from './error-report.css';

// Webpack supplies raw text. Later component refinements override the base rules.
export default [
  tokens,
  panel,
  controls,
  modal,
  header,
  sidebar,
  transcript,
  markdown,
  activity,
  approvals,
  inbox,
  composer,
  menus,
  continueMode,
  contextPicker,
  modelControls,
  chatOptions,
  instructions,
  tabs,
  settingsPage,
  privacySettings,
  workspace,
  messages,
  runCard,
  changeCard,
  suggestions,
  prompt,
  engineDialog,
  orchestratorService,
  cancellation,
  palette,
  chrome,
  conversation,
  workDetails,
  review,
  promptSurface,
  attachments,
  timing,
  contentReview,
  activityReceipt,
  folding,
  modelSettings,
  turnInspector,
  contextPopover,
  modelDescription,
  webSearch,
  searchSettings,
  apiKeys,
  mcpServers,
  connectedApps,
  systemPrompt,
  dictation,
  helperApp,
  skills,
  pinned,
  projects,
  jobs,
  errorReport,
].join('\n');
