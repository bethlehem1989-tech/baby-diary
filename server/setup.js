import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
const secret = () => randomBytes(24).toString('hex')
const config = ['HOST=127.0.0.1','PORT=3200',...['ACCESS_PASSWORD','VIEWER_PASSWORD','ADMIN_PASSWORD','WALLET_PASSWORD','SESSION_SECRET','READ_TOKEN'].map(name => name+'='+secret())]
writeFileSync(new URL('./.env',import.meta.url),config.join('\n')+'\n',{flag:'wx',mode:0o600})
console.log('已生成本地配置文件 server/.env。请在本机查看 ACCESS_PASSWORD，用它登录。请勿分享或提交该文件。')
