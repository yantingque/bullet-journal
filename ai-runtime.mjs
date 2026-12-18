import { modelAllocation } from './public/diagnostics-model.mjs';
export function createRuntimeProbe({model,fetchImpl=fetch,origin='http://127.0.0.1:11434'}) {
  let cached, pending;
  const matches = name => name === model || name === model + ':latest';
  async function read() {
    if (!model) return {status:'disabled',model:'',device:'unknown',checkedAt:new Date().toISOString()};
    if (cached && Date.now()-Date.parse(cached.checkedAt)<1500) return cached;
    if (pending) return pending;
    pending=(async()=>{
      const checkedAt=new Date().toISOString();
      try {
        const response=await fetchImpl(origin+'/api/ps',{redirect:'error',signal:AbortSignal.timeout(2000)});
        if(!response.ok)throw new Error();
        const data=await response.json(),loaded=data.models?.find(row=>matches(row.name)||matches(row.model));
        let status=loaded?'loaded':'unverified';
        if(!loaded){
          try{const tags=await fetchImpl(origin+'/api/tags',{redirect:'error',signal:AbortSignal.timeout(2000)});if(tags.ok){const available=await tags.json();status=available.models?.some(row=>matches(row.name)||matches(row.model))?'idle':'missing';}}catch{}
        }
        cached={status,model,device:loaded?modelAllocation(loaded):'unknown',checkedAt};
      } catch {cached={status:'offline',model,device:'unknown',checkedAt};}
      return cached;
    })();
    try{return await pending;}finally{pending=null;}
  }
  return {read};
}
export function pushFailure(error) {
  const code=Number(error?.statusCode);
  if([404,410].includes(code))return '接收裝置的推播訂閱已失效，請在該裝置重新按「用這台接收」。';
  if([401,403].includes(code))return `推播服務拒絕驗證（HTTP ${code}），請重新指定接收裝置並檢查服務設定。`;
  if(code===429)return '推播服務暫時限制發送頻率，系統將依重試排程再送。';
  if(code>=500)return `推播服務暫時異常（HTTP ${code}），請稍後重試。`;
  if(code)return `推播服務未接受請求（HTTP ${code}），請重新指定接收裝置後重試。`;
  return '無法連到推播服務或連線逾時，請檢查服務電腦的網路後重試。';
}
