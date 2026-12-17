/* Release-aware visits without interrupting work or adding polling requests. */
(function () {
  'use strict';
  const ide = window.EagleIDE = window.EagleIDE || {};
  const release = document.querySelector('meta[name="eagle-release"]')?.content || '';
  let refreshing = false;
  ide.assetUrl = src => release && src.startsWith('/static/')
    ? `${src}${src.includes('?') ? '&' : '?'}release=${encodeURIComponent(release)}` : src;
  ide.siteUpdate = {
    observe(next) {
      if (!release || !next || next === release || refreshing || document.hidden) return;
      // Other surfaces may contain private drafts. Refresh only a clean Home
      // visit; an ordinary navigation always revalidates the SPA document.
      if (!document.body.classList.contains('wiki-mode') ||
          !['/', '/wiki'].includes(location.pathname) ||
          [...document.querySelectorAll('[role="dialog"], .modal.show, .exam-builder-page')].some(el => el.getClientRects().length) ||
          window.LabExams?.isActive?.() ||
          window.LessonPlans?.hasUnsavedChanges?.() ||
          window.StudentNotebook?.hasUnsavedChanges?.() ||
          window.GroupProjects?.unsaved?.() ||
          !window.EagleIDE?.canRefreshForUpdate?.()) return;
      refreshing = true;
      location.reload();
    }
  };
})();
