import {NextResponse} from 'next/server';
import {currentUser,errorResponse} from '../../../../server/auth';
import {publicUser} from '../../../../server/policy.mjs';
import {orvaActive} from '../../../../server/orva-events';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{const u=await currentUser();if(u)orvaActive(u,req);return NextResponse.json({user:u?publicUser(u):null},{headers:{'Cache-Control':'no-store'}});}catch(e){return errorResponse(e);}}
