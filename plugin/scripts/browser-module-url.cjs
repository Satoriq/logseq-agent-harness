// Webpack otherwise expands import.meta.url to the build machine's absolute file URL.
// These browser-only dependencies run in both windows and workers.
module.exports = function browserModuleUrl(source) {
  return source.replaceAll('import.meta.url', 'globalThis.location.href');
};
