// Graph chat.lastUpdatedDateTime changes for membership, edits and other
// metadata. It is never a read receipt. Only the actual last message preview
// and the signed-in user's Graph viewpoint establish an unread conversation.
export function teamsChatUnread(chat,meId,localRead={}){
 const preview=chat?.lastMessagePreview,viewpoint=chat?.viewpoint;
 if(!preview||!viewpoint||viewpoint.isHidden===true||!Object.hasOwn(viewpoint,'lastMessageReadDateTime'))return false;
 const sent=Date.parse(preview.createdDateTime||'');
 if(!Number.isFinite(sent))return false;
 const from=String(preview.from?.user?.id||preview.from?.application?.id||'');
 if(from&&String(meId||'')===from)return false;
 if(preview.messageType&&preview.messageType!=='message')return false;
 const verifiedRead=Date.parse(viewpoint.lastMessageReadDateTime||'')||0;
 const local=Date.parse(localRead[chat.id]||'')||0;
 return sent>Math.max(verifiedRead,local);
}
export const teamsUnreadCount=(chats,meId,localRead)=>Array.isArray(chats)?chats.filter(chat=>teamsChatUnread(chat,meId,localRead)).length:0;
export const teamsReceiptKey=userId=>'pathfinder-teams-read-receipts:v2:'+String(userId||'');
export const readTeamsReceipts=userId=>{try{return JSON.parse(localStorage.getItem(teamsReceiptKey(userId))||'{}')||{}}catch{return {}}};
export function recordTeamsReceipt(userId,chatId,seenAt){
 if(!chatId||!Number.isFinite(Date.parse(seenAt||'')))return;
 const receipts=readTeamsReceipts(userId);
 if(Date.parse(receipts[chatId]||'')>=Date.parse(seenAt))return;
 receipts[chatId]=seenAt;try{localStorage.setItem(teamsReceiptKey(userId),JSON.stringify(receipts))}catch{}
}
export function publishTeamsUnread(userId,chats,meId){
 const count=teamsUnreadCount(chats,meId,readTeamsReceipts(userId));
 window.dispatchEvent(new CustomEvent('bps-unread-notification',{detail:{page:'OfficerInbox',count,absolute:true,source:'teams-direct',userId}}));
 return count;
}
