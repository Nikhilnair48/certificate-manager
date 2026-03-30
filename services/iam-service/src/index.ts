import "dotenv/config";
import Fastify from "fastify";
import { createLogger } from "@app/common-lib";
import healthRoute from "./routes/health.route.js";
import permissionsRoute from "./routes/permissions.get.route.js";
import templatesRoute from "./routes/templates.get.route.js";
import orgRolesList from "./routes/org.roles.list.route.js";
import orgRolesGet from "./routes/org.roles.get.route.js";
import orgRolesPost from "./routes/org.roles.post.route.js";
import orgRolesPatch from "./routes/org.roles.patch.route.js";
import orgRolesDelete from "./routes/org.roles.delete.route.js";
import orgRolesAssign from "./routes/org.roles.assign.route.js";
import orgRolesUnassign from "./routes/org.roles.unassign.route.js";
import s2sEffective from "./routes/s2s.effective.get.route.js";
import { seedRegistry } from "./repos/permissionRepo.js";

const log = createLogger("iam");
const app = Fastify({ loggerInstance: log });

app.register(healthRoute);
app.register(permissionsRoute);
app.register(templatesRoute);
app.register(orgRolesList);
app.register(orgRolesGet);
app.register(orgRolesPost);
app.register(orgRolesPatch);
app.register(orgRolesDelete);
app.register(orgRolesAssign);
app.register(orgRolesUnassign);
app.register(s2sEffective);

seedRegistry().then(() => log.info("IAM registry seeded")).catch((e) => log.error({err:e}, "seed failed"));

const port = Number(process.env.PORT || 4010);
app.listen({ port, host: "0.0.0.0" }).catch((e) => { log.error(e); process.exit(1); });