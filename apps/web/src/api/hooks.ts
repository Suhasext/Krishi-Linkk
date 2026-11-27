import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query';
import { api, type ApiError } from './client';

type Params = Record<string, string | number | boolean | null | undefined>;

/** GET helper. Pass `null` as the path to disable the query. */
export function useGet<T>(path: string | null, params?: Params) {
  return useQuery<T, ApiError>({
    queryKey: [path, params ?? null],
    queryFn: () => api<T>(path as string, { query: params }),
    enabled: path !== null,
  });
}

type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Mutation helper. The path may depend on the variables. All cached queries are invalidated on
 * success, which keeps lists, counts and the calendar consistent after any change.
 */
export function useSend<TVars = void, TRes = unknown>(
  method: Method,
  path: string | ((vars: TVars) => string),
  options: Omit<UseMutationOptions<TRes, ApiError, TVars>, 'mutationFn'> = {},
) {
  const client = useQueryClient();
  return useMutation<TRes, ApiError, TVars>({
    ...options,
    mutationFn: (vars) => {
      const url = typeof path === 'function' ? path(vars) : path;
      // Only object variables are sent as the JSON body. A string or no value (for example an
      // action name or an ID used to build the path) sends no body.
      const body = typeof vars === 'object' && vars !== null ? (vars as unknown) : undefined;
      return api<TRes>(url, { method, body });
    },
    onSuccess: async (...args) => {
      await client.invalidateQueries();
      await options.onSuccess?.(...args);
    },
  });
}
