import { SetMetadata } from "@nestjs/common";

export const PERMISSION_KEY = "aikodx_required_permission";

export interface RequiredPermission {
  resource: string;
  action: string;
}

export const RequirePermission = (resource: string, action: string) =>
  SetMetadata(PERMISSION_KEY, { resource, action } satisfies RequiredPermission);
