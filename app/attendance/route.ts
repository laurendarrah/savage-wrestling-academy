// Attendance (issue #437): each member's practices attended and missed. Owner only; the data is /api/payments?attendance=.
import html from './screen.html?raw';
import {ownerPage} from '../../lib/protected-page';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) { return ownerPage(request, html); }
