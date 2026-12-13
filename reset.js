/* Страница, куда ведёт ссылка из поддержки: пользователь сам задаёт новый пароль */
let ready=false;
const show=html=>{$('#app').innerHTML=html};
const card=(title,text,btn)=>`<div class="authwrap"><div class="card2"><div class="logoS" style="font-size:30px">${title}</div><p class="sub2">${text}</p>${btn}</div></div>`;

function formHTML(){
  return card('Новый пароль','Придумайте пароль (от 6 символов). Модератор его не увидит.',
    `<input id="p1" class="field-i" type="password" placeholder="Новый пароль" autocomplete="new-password">
     <input id="p2" class="field-i" type="password" placeholder="Повторите пароль" autocomplete="new-password">
     <div class="err" id="rerr"></div>
     <button class="btn" data-a="setpw">Сохранить пароль</button>`);
}

sb.auth.onAuthStateChange((ev,session)=>{
  if(ev==='PASSWORD_RECOVERY'||(session&&location.hash.includes('type=recovery'))){
    ready=true;show(formHTML());
  }
});
setTimeout(()=>{
  if(!ready)show(card('Ссылка не работает','Ссылка устарела или уже использована. Войдите в аккаунт и напишите в поддержку, чтобы получить новую.','<a class="btn" href="index.html">На главную</a>'));
},2500);

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a="setpw"]');if(!el)return;
  const p1=$('#p1').value,p2=$('#p2').value,err=$('#rerr');
  if(p1.length<6){err.textContent='Пароль минимум 6 символов';return}
  if(p1!==p2){err.textContent='Пароли не совпадают';return}
  const{error}=await sb.auth.updateUser({password:p1});
  if(error){err.textContent=ru(error);return}
  await sb.auth.signOut();
  show(card('Готово','Пароль изменён. Войдите с новым паролем.','<a class="btn" href="index.html">Войти</a>'));
});
