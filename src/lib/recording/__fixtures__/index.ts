import extensionCrossDomain from "./extension-cross-domain.json?raw";
import noRecordingStart from "./no-recording-start.json?raw";
import referenceBasic from "./reference-basic.json?raw";
import referenceResumed from "./reference-resumed.json?raw";

/** 所有錄製檔的第一個事件時間 */
export const T0 = 1796000000000;

export const fixtures = { referenceBasic, referenceResumed, noRecordingStart, extensionCrossDomain };
