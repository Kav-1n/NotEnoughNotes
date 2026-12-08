import type {
  SmartViewDateField,
  SmartViewDatePreset,
  SmartViewFilter,
  SmartViewRecord,
  SmartViewTagMode,
} from '@/model';

export type {
  SmartViewDateField,
  SmartViewDatePreset,
  SmartViewFilter,
  SmartViewRecord,
  SmartViewTagMode,
};

export interface SmartViewEvalOptions {
  readonly nowMs: number;
  readonly timeZone?: string | undefined;
}
