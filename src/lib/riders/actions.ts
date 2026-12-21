"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { normalizePlateNo } from "@/lib/domain/delivery";
import { canViewAudit } from "@/lib/domain/access";
import { normalizeMobile } from "@/lib/domain/pricing";
import { roundMoney } from "@/lib/domain/costing";
import { saveUploadedImage } from "@/lib/files";

const BACK = "/admin/riders";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(message: string): never {
  redirect(`${BACK}?error=${encodeURIComponent(message)}`);
}

function done(message: string): never {
  redirect(`${BACK}?notice=${encodeURIComponent(message)}`);
}

async function requireOwner() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canViewAudit(session.roles)) redirect("/staff?error=forbidden");
  return session;
}

interface RiderFields {
  fullName: string;
  mobile: string | null;
  plateNo: string | null;
  defaultFee: number;
  isActive: boolean;
}

function readFields(formData: FormData): RiderFields | string {
  const fullName = str(formData, "full_name");
  if (!fullName) return "Rider name is required.";
  if (fullName.length > 120) return "Rider name is too long.";

  const mobileRaw = str(formData, "mobile");
  let mobile: string | null = null;
  if (mobileRaw) {
    mobile = normalizeMobile(mobileRaw);
    if (!mobile) return "Enter a valid PH mobile number (e.g. 0917 123 4567).";
  }

  const feeRaw = str(formData, "default_fee");
  const defaultFee = feeRaw === "" ? 0 : Number(feeRaw);
  if (!Number.isFinite(defaultFee) || defaultFee < 0) {
    return "Default rider fee must be 0 or more.";
  }

  return {
    fullName,
    mobile,
    plateNo: normalizePlateNo(str(formData, "plate_no")),
    defaultFee: roundMoney(defaultFee),
    isActive: formData.get("is_active") === "on",
  };
}

type PhotoResult =
  | { ok: true; path: string | null | undefined }
  | { ok: false; error: string };

async function readPhoto(formData: FormData): Promise<PhotoResult> {
  if (formData.get("remove_photo") === "on") return { ok: true, path: null };
  const file = formData.get("photo");
  if (file instanceof File && file.size > 0) {
    try {
      return { ok: true, path: await saveUploadedImage(file, "riders") };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Could not upload the rider photo.",
      };
    }
  }
  return { ok: true, path: undefined };
}

export async function createRiderAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const fields = readFields(formData);
  if (typeof fields === "string") fail(fields);

  const photo = await readPhoto(formData);
  if (!photo.ok) fail(photo.error);

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      await client.query(
        `insert into riders (full_name, mobile, plate_no, default_fee, is_active, photo_path, created_by)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [
          fields.fullName,
          fields.mobile,
          fields.plateNo,
          fields.defaultFee,
          fields.isActive,
          photo.path ?? null,
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not add the rider."));
  }
  revalidatePath(BACK);
  revalidatePath("/staff/dispatch");
  done("Rider added.");
}

export async function resetRiderPinAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const riderId = str(formData, "rider_id");
  if (!UUID_RE.test(riderId)) fail("Missing rider.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      const result = await client.query<{ id: string }>(
        `update riders set
           pin_hash = null,
           pin_set_at = null,
           pin_failed_attempts = 0,
           pin_locked_until = null
         where id = $1
         returning id`,
        [riderId],
      );
      if (!result.rows[0]) throw new Error("Rider not found.");
      await client.query(`delete from rider_sessions where rider_id = $1`, [riderId]);
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not reset the rider PIN."));
  }
  revalidatePath(BACK);
  done("Rider PIN reset — the rider can create a new PIN using the mobile on their record.");
}

export async function updateRiderAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const riderId = str(formData, "rider_id");
  if (!UUID_RE.test(riderId)) fail("Missing rider.");
  const fields = readFields(formData);
  if (typeof fields === "string") fail(fields);

  const photo = await readPhoto(formData);
  if (!photo.ok) fail(photo.error);

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      const result = await client.query<{ id: string }>(
        `update riders set
           full_name = $2,
           mobile = $3,
           plate_no = $4,
           default_fee = $5,
           is_active = $6,
           photo_path = case when $7::boolean then $8 else photo_path end
         where id = $1
         returning id`,
        [
          riderId,
          fields.fullName,
          fields.mobile,
          fields.plateNo,
          fields.defaultFee,
          fields.isActive,
          photo.path !== undefined,
          photo.path ?? null,
        ],
      );
      if (!result.rows[0]) throw new Error("Rider not found.");
      if (!fields.isActive) {
        await client.query(`delete from rider_sessions where rider_id = $1`, [riderId]);
      }
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not save the rider."));
  }
  revalidatePath(BACK);
  revalidatePath("/staff/dispatch");
  done("Rider updated.");
}
