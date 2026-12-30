export const TERMS_DISCLAIMER_URL = 'https://github.com/Satoriq/logseq-agent-harness#disclaimer';

/** In the plugin's FileStorage folder (`~/.logseq/storages/<plugin id>/`). */
export const TERMS_RECORD_FILE = 'terms-acceptance.json';

/** The record file's own format, apart from the terms version. */
export const TERMS_RECORD_FORMAT = 1;

/** The first-run notice. When it changes in substance, change TERMS_VERSION in core too. */
export const TERMS_NOTICE_DIALOG = {
  instanceKey: 'terms-notice',
  paragraphBreak: '\n\n',
  class: {
    text: 'lsai-mic-help-text',
    primaryButton: 'lsai-primary',
    secondaryButton: 'lsai-btn2',
    linkButton: 'lsai-linkbtn',
  },
  text: {
    label: 'Plugin terms',
    title: 'Before you use this plugin',
    notice: [
      'This plugin is provided "as is", without warranty. Privacy safeguards can fail. A mistake or software bug could cause the plugin to change your private notes without your permission. The authors are not liable for any damage or leaked information.',
      "Cloud models receive notes you allow them to read. A bug in the plugin could also send them private notes by mistake. Use work notes or other people's data only if you have the right to send them to that provider. This plugin is not meant for medical, legal or other regulated records.",
      'You must accept these terms to use the plugin.',
    ].join('\n\n'),
    accept: 'I accept',
    acceptHint: 'Accept the disclaimer and the MIT license, and start the plugin',
    disclaimer: 'Read the full disclaimer',
    remove: 'Delete plugin',
    removeConfirm: 'Press again to delete',
    removeHint: 'Removes this plugin and its settings from Logseq. Your notes stay.',
    removeFailed: 'Could not delete the plugin. Open Plugins in Logseq and uninstall this plugin there.',
    saveFailed: 'Could not save your acceptance of the terms. Check plugin storage and disk space.',
  },
} as const;
