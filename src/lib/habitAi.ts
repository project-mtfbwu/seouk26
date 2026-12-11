/** AI step headlines for a habit (only when AI is on). Only the title, total minutes and your short context are sent. */
import { api } from './api';
import { getState } from './store';

export async function suggestSteps(title: string, minutes: number, context: string) {
  const r = await api.steps(getState().keys!, title, minutes, context);
  return r.steps;
}
