import { SetMetadata } from "@nestjs/common";

export const PERMISSION_KEY = "aikodx_required_permission";
export const REQUIRE_OWNER_KEY = "aikodx_require_owner";

export interface RequiredPermission {
  resource: string;
  action: string;
}

export const RequirePermission = (resource: string, action: string) =>
  SetMetadata(PERMISSION_KEY, { resource, action } satisfies RequiredPermission);

export const RequireOwner = () => SetMetadata(REQUIRE_OWNER_KEY, true);
