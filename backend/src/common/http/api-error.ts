import type { ApiErrorResponse } from "@tripcollab/shared";

export function apiError(
    code: string,
    message: string,
): ApiErrorResponse {
    return {
        error: {
            code,
            message,
            details: {}
        },
    };
}
