import { invalidateRoutes } from '@/router';
import { type ActionResult, error, ok } from '@/utils/actions';

export async function uploadFileIntoFolder(uuid: string): Promise<ActionResult<null>> {
	await invalidateRoutes();
	return ok(null);
}
