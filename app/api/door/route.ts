// Door check-in (issue #473). The owner sets up and turns off check-in iPads; a check-in iPad scans passes, searches
// today's roster by name and checks wrestlers in. See lib/door.ts for what the iPad may see and do.
import {ownerIdentity, accountReply, sameOrigin, securityHeaders} from '../../../lib/account-auth';
import {doorDevice, enableDevice, disableDevice, listDevices, doorSearch, doorScan, doorCheckIn, doorCookie, clearDoorCookie} from '../../../lib/door';
import {academyToday} from '../../../lib/public-schedule';
import {rateLimited} from '../../../lib/rate-limit';
import {withApi} from '../../../lib/api';
export const dynamic = 'force-dynamic';

// On a check-in iPad the screen is the check-in screen, unless the owner asks to manage (?manage=1). The owner elsewhere
// gets the setup screen. Anyone else is told how this works.
export const GET = withApi(GET_); async function GET_(request: Request) {
  const manage = new URL(request.url).searchParams.get('manage') === '1';
  const device = await doorDevice(request);
  if (device && !manage) {
    // Using the iPad keeps its key from running out (browsers keep a cookie at most 400 days).
    const headers = securityHeaders(); headers.append('Set-Cookie', doorCookie(device.token));
    return accountReply({mode: 'kiosk', device: {name: device.name}, today: academyToday()}, 200, headers);
  }
  const owner = await ownerIdentity(request), reply = (b: unknown, s = 200) => accountReply(b, s, owner.headers);
  if (owner.owner) return reply({mode: 'manage', devices: await listDevices(), thisDevice: device?.id ?? null});
  if (device) return reply({mode: 'kiosk', device: {name: device.name}, today: academyToday()});
  return reply({mode: 'none', error: 'This iPad is not set up for check-in. The owner sets it up here while signed in.'}, 403);
}

export const POST = withApi(POST_); async function POST_(request: Request) {
  if (!sameOrigin(request)) return accountReply({error: 'Invalid request origin.'}, 403);
  if (!request.headers.get('content-type')?.includes('application/json')) return accountReply({error: 'JSON required.'}, 415);
  const raw = await request.text();
  if (raw.length > 1024) return accountReply({error: 'Request too large.'}, 413);
  let input: any;
  try { input = JSON.parse(raw); } catch { return accountReply({error: 'Invalid request.'}, 400); }

  // ---------- The owner: set up this iPad, or turn one off ----------
  if (input?.action === 'enable' || input?.action === 'disable') {
    const owner = await ownerIdentity(request), reply = (b: unknown, s = 200) => accountReply(b, s, owner.headers);
    if (!owner.owner) return reply({error: 'Sign in as the owner to set up check-in iPads.'}, 403);
    if (input.action === 'enable') {
      const was = await doorDevice(request);
      if (was) await disableDevice(was.id, owner.owner.userId);
      const d = await enableDevice(input.name, owner.owner.userId);
      owner.headers.append('Set-Cookie', doorCookie(d.token));
      return reply({ok: true, device: {id: d.id, name: d.name}, devices: await listDevices()});
    }
    const here = await doorDevice(request);
    const r = await disableDevice(input.id, owner.owner.userId);
    if (r.status !== 200) return reply({error: r.error}, r.status);
    if (here?.id === input.id) owner.headers.append('Set-Cookie', clearDoorCookie());
    return reply({ok: true, devices: await listDevices()});
  }

  // ---------- A check-in iPad ----------
  const device = await doorDevice(request);
  if (!device) return accountReply({error: 'This iPad is not set up for check-in. Ask the owner.'}, 403);
  if (input?.action === 'search') {
    if (await rateLimited(request, 'door-search:' + device.id, 120)) return accountReply({error: 'Slow down a little, then type your name again.'}, 429);
    return accountReply({ok: true, ...(await doorSearch(input.q))});
  }
  if (input?.action === 'scan' || input?.action === 'checkin') {
    if (await rateLimited(request, 'door-checkin:' + device.id, 60)) return accountReply({error: 'Too many check-ins at once. Wait a moment and try again.'}, 429);
    if (input.action === 'scan') {
      if (typeof input.code !== 'string' || input.code.length > 100) return accountReply({error: 'Scan a pass.'}, 400);
      return accountReply({ok: true, ...(await doorScan(input.code, device))});
    }
    return accountReply({ok: true, ...(await doorCheckIn({userId: input.userId, wrestlerId: input.wrestlerId}, device))});
  }
  return accountReply({error: 'Invalid request.'}, 400);
}
