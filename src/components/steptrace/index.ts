// 步跡自有元件。只吃 props，不呼叫 chrome.*、不碰 IndexedDB。
export { Bib, BibScenario, BibTag } from "./Bib";
export { CancelRecording } from "./CancelRecording";
export { PauseButton } from "./PauseButton";
export { Checkpoints, CheckpointList, CheckpointRoute } from "./Checkpoints";
export { Chip } from "./Chip";
export { ClockBoard } from "./ClockBoard";
export { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
export { DropZone } from "./DropZone";
export { EventMark, MarkLegend } from "./EventMark";
export { EventStrip } from "./EventStrip";
export { LiveIndicator } from "./LiveIndicator";
export { Notice } from "./Notice";
export { RecordingList, RecordingRow } from "./RecordingRow";
export { SectionHeader } from "./SectionHeader";
export { SummaryBoard } from "./SummaryBoard";
export {
  formatMonthDayPadded,
  formatTotalLength,
  formatTotalSize,
  MIN_SCALE,
  SUMMARY_DAYS,
  summarizeRecordings,
  type RecordingSummary,
  type SummaryDay,
  type SummaryItem,
  type SummaryValue,
} from "./summary";
export { formatBibNumber, formatClock, formatGap, formatSpoken } from "./format";
export { stationIndexOf, toRouteStations } from "./route";
export { layoutStrip, type PlacedMark } from "./strip";
export type {
  CheckpointItem,
  CheckpointLevel,
  CheckpointsMode,
  CheckpointsView,
  RouteStation,
  StripMark,
} from "./types";
export { RoleCombobox, RoleField, RoleTags } from "./RoleCombobox";
export { NOT_READY_BUTTON_CLASS, StartButton } from "./StartButton";
export { EditRecordingDialog, type EditRecordingValue } from "./EditRecordingDialog";
export {
  EDIT_ROLE_HINT,
  EDIT_SAVE_HINT_NOT_READY,
  RENAME_DUPLICATE_NOTICE,
  roleRowsOf,
  type EditRoleRow,
  type EditRoleSource,
} from "./edit-model";
export {
  EMPTY_ROLES_HELP,
  moveActive,
  newRoleLabel,
  ROLE_FIELD_HINT,
  ROLE_TAGS_MAX,
  roleOptionsOf,
  START_HINT_NOT_READY,
  START_HINT_READY,
  visibleTagsOf,
  type RoleOption,
} from "./role-model";
export { ReplayModeToggle, type ReplayModeValue } from "./ReplayModeToggle";
export { ProjectBand } from "./ProjectBand";
