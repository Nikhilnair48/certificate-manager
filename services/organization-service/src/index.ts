import 'dotenv/config';
import Fastify from 'fastify';
import { createLogger } from '@app/common-lib';

import health from './routes/health.route';
import orgPost from './routes/organizations.post.route';
import orgGet from './routes/organizations.get.route';
import orgList from './routes/organizations.list.route';
import orgPatch from './routes/organizations.patch.route';

import memPost from './routes/memberships.post.route';
import memPatch from './routes/memberships.patch.route';
import memList from './routes/memberships.list.route';

import invPost from './routes/invites.post.route';
import invAccept from './routes/invites.accept.route';

// Internal S2S
import memGetInternal from './routes/memberships.get.internal.route';

const log = createLogger('organization');
const app = Fastify({ loggerInstance: log });

// Register once each
app.register(health);
app.register(orgPost);
app.register(orgGet);
app.register(orgList);
app.register(orgPatch);
app.register(memPost);
app.register(memPatch);
app.register(memList);
app.register(invPost);
app.register(invAccept);
app.register(memGetInternal);

// Print to confirm no dupes
app.after(() => { app.log.info('\n' + app.printRoutes()); });

const port = Number(process.env.PORT || 4002);
app.listen({ port, host: '0.0.0.0' }).catch(err => { app.log.error(err); process.exit(1); });