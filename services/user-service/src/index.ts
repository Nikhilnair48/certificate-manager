import "dotenv/config";
import Fastify from "fastify";
import { createLogger } from "@app/common-lib";

import health from "./routes/health.route";
import postUser from "./routes/users.post.route";
import getUser from "./routes/users.get.route";
import listUsers from "./routes/users.list.route";
import patchUser from "./routes/users.patch.route";
import deactivateUser from "./routes/users.deactivate.route";
import lookupInternal from "./routes/users.lookup.internal.route";

const log = createLogger("user");
const app = Fastify({ loggerInstance: log });

app.register(health);
app.register(postUser);
app.register(getUser);
app.register(listUsers);
app.register(patchUser);
app.register(deactivateUser);
app.register(lookupInternal);

app.after(() => { app.log.info("\n" + app.printRoutes()); });

const port = Number(process.env.PORT || 4001);
app.listen({ port, host: "0.0.0.0" }).catch(err => { app.log.error(err); process.exit(1); });