import { preparedExportFile } from "../../../../lib/export-forms";

// A prepared export's file, for the person who asked: the API checks, the bytes pass through.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return preparedExportFile(request, (await params).id);
}
