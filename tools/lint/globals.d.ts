// Ambient declarations for vendored libraries, Safari WebKit DOM APIs, and
// window-exported IIFE modules used across Rehearsal's classic web/*.js scripts.

// Vendored third-party libraries (web/vendor/)
declare var Vex: any;
declare var opensheetmusicdisplay: any;
declare var pdfjsLib: any;
declare var Soundfont: any;
declare var Tone: any;
declare var webkitAudioContext: typeof AudioContext;
declare var google: any;
declare var JSZip: any;

// First-party IIFE modules that attach their public API onto window.<NAME>
declare var HW_API: any;
declare var CURRICULUM: any;
declare var BAND_FING: any;
declare var BAND_SCALES: any;
declare var BAND_AUDIO: any;
declare var VOCAB_GAMES: any;
declare var HW_PROGRESS: any;
declare var HW_PGOAL: any;
declare var HW_SAMPLE_MUSICXML: any;
declare var FIRST_RUN: any;
declare var SETUP_PASTE: any;
declare var openAvCal: any;
declare var hwRegisterFile: any;
declare var hwInstallScoreHook: any;
declare var srBuildToView: any;
declare var grHoldLastUps: any;
declare var grLiveOn: any;
declare var grLiveToggle: any;
declare var refreshMetros: any;
declare var mountScanFix: any;

// Safari / WebKit prefixed DOM APIs used alongside standard properties
interface Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}
interface HTMLMediaElement {
  webkitPreservesPitch?: boolean;
}
interface Window {
  [key: string]: any;
}
