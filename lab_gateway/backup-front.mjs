// Same public application listener for deployments without the path PVE relay.
import http from 'node:http';
import {installApplicationForwarding} from './front.mjs';
const server = http.createServer();
installApplicationForwarding(server, null, {backendPort: Number(process.env.EAGLEIDE_BACKUP_BACKEND_PORT), key: process.env.EAGLEIDE_BACKUP_FRONT_KEY});
server.on('error', () => {console.error('Backup application listener could not start.'); process.exitCode = 1;});
server.listen(Number(process.env.EAGLEIDE_BACKUP_PUBLIC_PORT), process.env.EAGLEIDE_BACKUP_PUBLIC_HOST, () => console.log('EagleIDE backup front listening.'));
process.on('SIGTERM', () => {server.closeAllConnections(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref();});
