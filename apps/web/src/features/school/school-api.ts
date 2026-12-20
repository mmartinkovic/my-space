import type { ApiClient } from '@projectu/core-api-client';
import {
  deadlineListResponseSchema,
  subjectListResponseSchema,
  type DeadlineListResponse,
  type DeadlineStatus,
  type SubjectId,
  type SubjectListResponse,
} from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';
import { unwrap } from '../../lib/unwrap.ts';

/** Which deadlines the list shows: one view, of all subjects or of one. */
export type DeadlineFilter = {
  readonly status: DeadlineStatus;
  /** `null` = all subjects. */
  readonly subjectId: SubjectId | null;
};

/** Each call rejects with an `ApiRequestError` when the API refuses or cannot be reached. */
export type SchoolSource = {
  readonly loadDeadlines: (filter: DeadlineFilter) => Promise<DeadlineListResponse>;
  readonly loadSubjects: () => Promise<SubjectListResponse>;
};

export const createSchoolSource = ({ api }: { readonly api: ApiClient }): SchoolSource => ({
  loadDeadlines: ({ status, subjectId }) =>
    unwrap(
      api.get('/api/deadlines', {
        schema: deadlineListResponseSchema,
        query: { status, subjectId: subjectId ?? undefined },
      }),
    ),
  loadSubjects: () => unwrap(api.get('/api/subjects', { schema: subjectListResponseSchema })),
});

/** The deadlines and subjects APIs over the web API client. */
export const schoolSource = createSchoolSource({ api: apiClient });
