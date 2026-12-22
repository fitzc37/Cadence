const el = id => document.getElementById(id);
const fmt = n => new Intl.NumberFormat().format(n || 0);
const date = value => value ? new Date(value).toLocaleDateString() : "—";
export function initDashboard(rpc) {
  let offset = 0, search = "", total = 0, serial = 0;
  function showAccount(u) {
    const dialog=el("account-dialog"), list=el("account-details"); list.replaceChildren();
    for(const [label,value] of [["Account ID",u.id],["Name",u.display_name || "—"],["Email",u.email || "—"],["Role",u.is_anonymous ? "Guest" : u.role],["Last visit",date(u.last_seen_at)],["Email confirmed",u.confirmed?"Yes":"No"],["Banned",u.banned?"Yes":"No"],["Joined",date(u.created_at)],["Last sign-in",date(u.last_sign_in_at)],["Tracks",u.track_count],["Tasks",u.task_count]]) {
      const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=label;dd.textContent=value;list.append(dt,dd);
    }
    el("manage-account").hidden=u.role==="developer" || !u.email || (u.role!=="admin" && (!u.confirmed || u.banned));
    el("manage-account").onclick=()=>{
      const form=el("manage-form");form.elements.email.value=u.email;form.elements.action.value=u.role==="admin"?"revoke":"grant";
      dialog.close();el("manage").scrollIntoView({behavior:"smooth",block:"center"});form.elements.email.focus({preventScroll:true});
    };
    dialog.showModal();
  }
  el("close-account").addEventListener("click",()=>el("account-dialog").close());
  async function directory() {
    const ticket = ++serial;
    const data = await rpc("cadence_user_directory_v2", {p_search:search,p_offset:offset,p_limit:25});
    if (ticket !== serial) return;
    total = data.total; const body = el("user-rows"); body.replaceChildren();
    for (const u of data.users) {
      const tr = document.createElement("tr");
      const first = document.createElement("td"); const name = document.createElement("strong");
      name.textContent = u.display_name || "Account"; const email = document.createElement("small");
      email.textContent = u.email || "No email"; first.append(name,email); const details=document.createElement("button"); details.type="button"; details.className="detail-link"; details.textContent="View details"; details.addEventListener("click",()=>showAccount(u)); first.append(details); tr.append(first);
      for (const value of [u.is_anonymous ? "Guest" : u.role,u.is_anonymous ? "Anonymous" : u.banned ? "Banned" : u.confirmed ? "Confirmed" : "Unconfirmed",date(u.created_at),date(u.last_sign_in_at),u.track_count,u.task_count]) {
        const td = document.createElement("td"); td.textContent = value; tr.append(td);
      }
      body.append(tr);
    }
    if (!data.users.length) { const tr=document.createElement("tr"), td=document.createElement("td"); td.colSpan=7; td.textContent="No matching accounts."; tr.append(td); body.append(tr); }
    el("page-label").textContent = total ? (offset+1)+"–"+Math.min(offset+25,total)+" of "+fmt(total) : "0 accounts";
    el("prev").disabled = offset===0; el("next").disabled = offset+25>=total;
  }
  const handle = fn => async e => { e.preventDefault(); try { await fn(e); } catch(err) { el("status").textContent=err.message; } };
  el("search-form").addEventListener("submit",handle(async e=>{search=String(new FormData(e.target).get("search")).trim();offset=0;await directory();}));
  el("prev").addEventListener("click",handle(async()=>{offset=Math.max(0,offset-25);await directory();}));
  el("next").addEventListener("click",handle(async()=>{offset+=25;await directory();}));
  return async function render(role, base, { refresh = false } = {}) {
    const directoryReady = role === "developer" && !refresh ? directory() : Promise.resolve();
    const data = await rpc("cadence_admin_analytics");
    const metrics = el("metrics"); metrics.replaceChildren();
    for (const [label,value] of [["Total users",base.users],["Active in 30 days",data.active_30d],["New in 30 days",data.new_30d],["Tracks",base.tracks],["Tasks",base.tasks],["Events in 30 days",data.events_30d],["Focus minutes",data.focus_minutes_30d],["Admins",base.admins]]) {
      const card=document.createElement("div");card.className="metric";const count=document.createElement("strong"),text=document.createElement("span");
      count.textContent=fmt(value);text.textContent=label;card.append(count,text);metrics.append(card);
    }
    const chart=el("chart");chart.replaceChildren();
    const max=Math.max(1,...data.days.flatMap(d=>[d.signups,d.events]));
    for(const d of data.days){
      const day=document.createElement("div");day.className="day";day.title=date(d.day)+": "+d.signups+" signups, "+d.events+" events";
      for(const [type,n] of [["signups",d.signups],["events",d.events]]){
        const bar=document.createElement("div");bar.className="bar "+type;bar.style.height=(n/max*100)+"%";day.append(bar);
      }chart.append(day);
    }
    el("chart-caption").textContent="Daily counts, "+date(data.days[0].day)+" – "+date(data.days.at(-1).day)+". Hover over a column for details.";
    for(const id of ["users","users-nav"]) el(id).hidden=role!=="developer";
    el("audit-nav").hidden=role!=="developer";
    await directoryReady;
  };
}



