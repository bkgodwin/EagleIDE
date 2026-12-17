/* Load large, optional EagleIDE features only when the user opens them. */
(function () {
  'use strict';

  const definitions = {
    serverBackups: ['/static/js/admin-backups.js?v=20261216-3'],
    adminCleanup: ['/static/js/admin-cleanup.js?v=20261109-history'],
    externalToolsAdmin: ['/static/js/external-tools-admin.js?v=20261020-storage-1'],
    labDiagrams: ['/static/css/features/lab-diagrams.css?v=20261206-electrical-refinement', '/static/js/diagram-components.js?v=20261206-electrical-refinement', '/static/js/diagram-program.js?v=20261206-electrical-refinement', '/static/js/diagram-routing.js?v=20261206-electrical-refinement', '/static/js/diagram-rack.js?v=20261206-electrical-refinement', '/static/js/diagram-cables.js?v=20261206-electrical-refinement', '/static/js/diagram-wire-view.js?v=20261206-electrical-refinement', '/static/js/diagram-electrical.js?v=20261206-electrical-refinement', '/static/js/diagram-electrical-art.js?v=20261206-electrical-refinement', '/static/js/diagram-electrical-routing.js?v=20261206-electrical-refinement', '/static/js/diagram-model.js?v=20261206-electrical-refinement', '/static/js/diagram-code-workspace.js?v=20261208-class-results', '/static/js/diagram-program-ui.js?v=20261206-electrical-refinement', '/static/js/diagram-editor.js?v=20261208-class-results'],
    labDiagramPreview: ['/static/js/diagram-components.js?v=20261206-electrical-refinement', '/static/js/diagram-program.js?v=20261206-electrical-refinement', '/static/js/diagram-routing.js?v=20261206-electrical-refinement', '/static/js/diagram-rack.js?v=20261206-electrical-refinement', '/static/js/diagram-cables.js?v=20261206-electrical-refinement', '/static/js/diagram-wire-view.js?v=20261206-electrical-refinement', '/static/js/diagram-electrical.js?v=20261206-electrical-refinement', '/static/js/diagram-electrical-art.js?v=20261206-electrical-refinement', '/static/js/diagram-electrical-routing.js?v=20261206-electrical-refinement', '/static/js/diagram-model.js?v=20261206-electrical-refinement'],
    studentExamReport: ['/static/js/lab-exam-chart.js?v=20261216-report-release', '/static/js/student-exam-report.js?v=20261216-report-release'],
    labExamDashboard: ['/static/js/lab-exam-chart.js?v=20261216-report-release', '/static/js/lab-report-coding.js?v=20261210-exams-system-2', '/static/js/lab-report-content.js?v=20261217-dashboard-controls', '/static/js/exam-monitor-tools.js?v=20261217-dashboard-controls', '/static/js/lab-exam-dashboard.js?v=20261217-dashboard-controls'],
    eagleLab: ['/static/js/lab-report-coding.js?v=20261210-exams-system-2', '/static/js/lab-report-content.js?v=20261217-dashboard-controls', '/static/js/eagle-lab.js?v=20261217-dashboard-controls', '/static/js/lab-manual.js?v=20261206-the-lab', '/static/js/lab-report-editor.js?v=20261210-exam-grading-3'],
    infraSim: ['/static/css/features/infra-sim.css?v=20261207-lab', '/static/js/infra-sim.js?v=20261208-navigation'],
    labSettings: ['/static/css/features/infra-sim.css?v=20261207-lab', '/static/js/lab-infra-settings.js?v=20261207-public-access-2'],
    wifiSite: [
      '/static/css/features/wifi-site.css?v=20261207-lab',
      '/static/js/wifi-site-model.js?v=20261117-residential',
      '/static/js/wifi-site-design.js?v=20261117-office-campus',
      '/static/js/wifi-site-view.js?v=20261116-infra-polish',
      '/static/js/wifi-site-heatmap.js?v=20261116-rack-radio',
      '/static/js/wifi-cabling-model.js?v=20261117-residential',
      '/static/js/wifi-site-client-model.js?v=20261118-infra-usability',
      '/static/js/wifi-site-network.js?v=20261118-infra-usability',
      '/static/js/wifi-site-clients.js?v=20261118-infra-usability',
      '/static/js/wifi-site-racks.js?v=20261118-guided-labs',
      '/static/js/wifi-site-cabling.js?v=20261117-residential',
      '/static/js/wifi-site-structure.js?v=20261115-stadium',
      '/static/js/wifi-site-example.js?v=20261116-infra-polish',
      '/static/js/wifi-site-export.js?v=20261118-infra-usability',
      '/static/js/wifi-site-tutorials.js?v=20261207-lab',
      '/static/js/wifi-site-starter.js?v=20261207-lab',
      '/static/js/wifi-lab-assessment.js?v=20261118-guided-labs',
      '/static/js/wifi-site.js?v=20261207-lab',
    ],
    wikiTools: [
      '/static/css/features/wiki-tools.css?v=20260921-1',
      '/static/js/wiki-tools.js?v=20260921-1',
    ],
  };
  const pending = new Map();
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-eagle-feature-src="${src}"]`);
      if (existing?.dataset.loaded === 'true') {
        resolve();
        return;
      }
      if (existing) {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', () => reject(new Error(`Could not load ${src}`)), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.dataset.eagleFeatureSrc = src;
      script.addEventListener('load', () => {
        script.dataset.loaded = 'true';
        resolve();
      }, { once: true });
      script.addEventListener('error', () => {
        script.remove();
        reject(new Error(`Could not load ${src}`));
      }, { once: true });
      document.head.appendChild(script);
    });
  }

  function loadStylesheet(href) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`link[data-eagle-feature-href="${href}"]`);
      if (existing?.dataset.loaded === 'true') {
        resolve();
        return;
      }
      if (existing) {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', () => reject(new Error(`Could not load ${href}`)), { once: true });
        return;
      }
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.eagleFeatureHref = href;
      link.addEventListener('load', () => {
        link.dataset.loaded = 'true';
        resolve();
      }, { once: true });
      link.addEventListener('error', () => {
        link.remove();
        reject(new Error(`Could not load ${href}`));
      }, { once: true });
      document.head.appendChild(link);
    });
  }

  function loadAsset(src) {
    src = window.EagleIDE?.assetUrl?.(src) || src;
    return src.includes('.css?') || src.endsWith('.css') ? loadStylesheet(src) : loadScript(src);
  }

  function load(name) {
    if (!definitions[name]) return Promise.reject(new Error(`Unknown EagleIDE feature: ${name}`));
    if (name === 'eagleLab' && window.EagleLab && window.LabReportEditor && window.LabManual) return Promise.resolve();
    if (name === 'wikiTools' && window.WikiTools) return Promise.resolve();
    if (pending.has(name)) return pending.get(name);
    const request = definitions[name]
      .reduce((chain, src) => chain.then(() => loadAsset(src)), Promise.resolve())
      .catch(error => {
        pending.delete(name);
        throw error;
      });
    pending.set(name, request);
    return request;
  }

  async function openEagleLab(trigger, options) {
    window.WikiReader?.disposeActiveContent?.();
    if (trigger) { trigger.disabled = true; trigger.setAttribute('aria-busy', 'true'); }
    try {
      await load('eagleLab');
      await window.EagleLab?.show?.(options || {});
    } catch (error) {
      console.error('The Lab failed to load:', error);
      window.alert('The Lab could not be loaded. Refresh the page and try again.');
    } finally {
      if (trigger) { trigger.disabled = false; trigger.removeAttribute('aria-busy'); }
    }
  }

  async function openExamDashboard(assignment, trigger) {
    if(trigger){trigger.disabled=true;trigger.setAttribute('aria-busy','true');}
    try{await load('labExamDashboard');return await window.LabExamDashboard.open(assignment);}
    catch(error){alert(error.message || 'The exam dashboard could not open.');}
    finally{if(trigger?.isConnected){trigger.disabled=false;trigger.removeAttribute('aria-busy');}}
  }

  async function openLabReport(assignmentId, assignment, options) {
    await load('eagleLab');
    return window.EagleLab?.openReportById?.(assignmentId, assignment, options);
  }

  const eagleLabTriggerSelector = '#eagleLabViewBtn, [data-view="dash-eagle-lab"], [data-admin-settings-section="eagle-lab"]';
  document.addEventListener('pointerover', event => {
    if (event.target.closest?.(eagleLabTriggerSelector)) load('eagleLab').catch(() => {});
  }, { passive: true, capture: true });
  document.addEventListener('focusin', event => {
    if (event.target.closest?.(eagleLabTriggerSelector)) load('eagleLab').catch(() => {});
  }, true);
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('#eagleLabViewBtn');
    if (!trigger || window.EagleLab) return;
    event.preventDefault(); event.stopImmediatePropagation(); openEagleLab(trigger,{tab:'reports'});
  }, true);
  document.addEventListener('click', event => {
    if (!event.target.closest?.('[data-admin-settings-section="eagle-lab"]')) return;
    load('eagleLab').then(() => window.EagleLab?.loadAdmin?.()).catch(() => {});
  }, true);


  window.EagleFeatures = Object.freeze({
    load,
    openEagleLab,
    openLabReport,
    openExamDashboard,
    isLoaded: name => (
      (name === 'eagleLab' && !!window.EagleLab)
      || (name === 'wikiTools' && !!window.WikiTools)
    ),
  });
})();
