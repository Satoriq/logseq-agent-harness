import { parseArgs } from 'node:util';
import { checkedValue, isLabel, numberUpTo } from '../option-values.ts';
import { HARNESS_ERROR, MAX_LABS, USUAL_LABS } from './harness-constants.ts';
import { WORK_ERROR } from '../work/work-constants.ts';

const DEFAULT_LABEL = 'now';

export type HarnessOptions = {
  /** Groups and ids of checks. Every check when left out. */
  only: string[] | undefined;
  /** The name under which the results are kept, to compare them with others later. */
  label: string;
  /** How many checks run at the same time. */
  places: number;
  save: boolean;
};

export function readHarnessOptions(args: string[]): HarnessOptions {
  const { values } = parseArgs({
    args,
    options: {
      only: { type: 'string' },
      label: { type: 'string', default: DEFAULT_LABEL },
      places: { type: 'string', default: String(USUAL_LABS) },
      save: { type: 'boolean', default: false },
    },
  });
  return {
    only: values.only?.split(','),
    label: checkedValue(values.label, isLabel, WORK_ERROR.label),
    places: numberUpTo(values.places, MAX_LABS, HARNESS_ERROR.places),
    save: values.save,
  };
}
