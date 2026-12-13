'use strict';
(()=>{
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const command=(name,label,extra='')=>`<button data-ls="${name}" ${extra}>${label}</button>`;
  function frame(root,id,tools,body){
    const owner=document.createElement('section');
    owner.className='ls-app ls-'+id;
    owner.innerHTML=`<header data-drag>${traffic()}<strong>${window.leisureApps[id].name}</strong><div>${tools}</div></header><main>${body}</main>`;
    root.replaceChildren(owner);
    const q=s=>owner.querySelector(s),b=key=>q('[data-ls="'+key+'"]');
    const actions=Object.create(null),cleanup=[];
    const ui={owner,q,b,actions,cleanup,disposed:false};
    owner.addEventListener('click',async e=>{
      const btn=e.target.closest('button[data-ls]');
      if(!btn||btn.disabled||ui.disposed)return;
      try{await actions[btn.dataset.ls]?.(btn,e);}
      catch(error){if(!ui.disposed)toast(error);}
    });
    root.addEventListener('dispose',()=>{ui.disposed=true;for(const end of cleanup)end();},{once:true});
    return ui;
  }

  // The board is stored from a8 to h1. Uppercase pieces are white.
  const col=i=>i%8,row=i=>Math.floor(i/8),square=(x,y)=>x>=0&&x<8&&y>=0&&y<8?y*8+x:-1;
  const nameOf=i=>'abcdefgh'[col(i)]+(8-row(i));
  const who=p=>!p?null:p===p.toUpperCase()?'w':'b';
  const enemy=side=>side==='w'?'b':'w';
  const rays=[[0,1],[0,-1],[1,0],[-1,0],[1,1],[-1,1],[1,-1],[-1,-1]];
  const jumps=[[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
  function chessStart(){
    return {board:[...'rnbqkbnrpppppppp'+' '.repeat(32)+'PPPPPPPPRNBQKBNR'].map(c=>c.trim()),
      turn:'w',rights:'KQkq',ep:-1,half:0};
  }
  function attacked(board,to,side){
    const x=col(to),y=row(to),white=side==='w';
    for(const dx of [-1,1])if(board[square(x+dx,y+(white?1:-1))]===(white?'P':'p'))return true;
    for(const [dx,dy] of jumps)if(board[square(x+dx,y+dy)]===(white?'N':'n'))return true;
    for(let i=0;i<8;i++){
      const [dx,dy]=rays[i];
      for(let d=1;d<8;d++){
        const at=square(x+dx*d,y+dy*d);
        if(at<0)break;
        const p=board[at];if(!p)continue;
        if(who(p)===side){
          const k=p.toLowerCase();
          if(k==='q'||k===(i<4?'r':'b')||k==='k'&&d===1)return true;
        }
        break;
      }
    }
    return false;
  }
  function check(s,side=s.turn){
    const king=s.board.indexOf(side==='w'?'K':'k');
    return king<0||attacked(s.board,king,enemy(side));
  }
  function advance(s,m){
    const {from,to,promote}=m,board=s.board.slice(),piece=board[from],pawn=piece.toLowerCase()==='p';
    const captured=board[to]||m.ep;
    board[from]='';board[to]=promote||piece;
    if(m.ep)board[to+(s.turn==='w'?8:-8)]='';
    if(m.castle){
      const rook=from+(to>from?3:-4);
      board[(from+to)/2]=board[rook];board[rook]='';
    }
    let rights=s.rights;
    if(piece==='K')rights=rights.replace(/[KQ]/g,'');
    if(piece==='k')rights=rights.replace(/[kq]/g,'');
    for(const pos of [from,to]){
      const flag=({0:'q',7:'k',56:'Q',63:'K'})[pos];
      if(flag)rights=rights.replace(flag,'');
    }
    return {board,turn:enemy(s.turn),rights,ep:pawn&&Math.abs(from-to)===16?(from+to)/2:-1,half:pawn||captured?0:s.half+1};
  }
  function legal(s){
    const board=s.board,side=s.turn,white=side==='w',moves=[];
    for(let from=0;from<64;from++){
      const piece=board[from];
      if(who(piece)!==side)continue;
      const kind=piece.toLowerCase(),x=col(from),y=row(from);
      const add=(to,extra={})=>{
        if(to<0||who(board[to])===side||board[to].toLowerCase()==='k')return;
        if(kind==='p'&&(row(to)===0||row(to)===7)){
          for(const promote of white?'QRBN':'qrbn')moves.push({from,to,promote});
        }else moves.push({from,to,...extra});
      };
      if(kind==='p'){
        const dy=white?-1:1,forward=square(x,y+dy);
        if(forward>=0&&!board[forward]){
          add(forward);
          if(y===(white?6:1)&&!board[forward+8*dy])add(forward+8*dy);
        }
        for(const dx of [-1,1]){
          const to=square(x+dx,y+dy);
          if(to<0)continue;
          if(board[to])add(to);
          else if(to===s.ep&&board[to-8*dy]===(white?'p':'P'))add(to,{ep:true});
        }
      }else if(kind==='n'){
        for(const [dx,dy] of jumps)add(square(x+dx,y+dy));
      }else{
        for(let i=0;i<8;i++){
          if((kind==='r'&&i>=4)||(kind==='b'&&i<4))continue;
          const [dx,dy]=rays[i];
          for(let d=1;d<8;d++){
            const to=square(x+dx*d,y+dy*d);
            if(to<0)break;
            add(to);if(kind==='k'||board[to])break;
          }
        }
        if(kind==='k'&&from===(white?60:4)&&!check(s)){
          for(const step of [1,-1]){
            const flag=step===1?'K':'Q';
            if(!s.rights.includes(white?flag:flag.toLowerCase()))continue;
            if(board[from+(step===1?3:-4)]!==(white?'R':'r'))continue;
            if(board[from+step]||board[from+2*step]||step===-1&&board[from-3])continue;
            if(!attacked(board,from+step,enemy(side)))add(from+2*step,{castle:true});
          }
        }
      }
    }
    return moves.filter(move=>!check(advance(s,move),side));
  }
  function position(s,moves){
    return s.board.map(p=>p||'.').join('')+' '+s.turn+' '+s.rights+' '+(moves.some(m=>m.ep)?s.ep:'-');
  }
  function insufficient(s){
    const men=s.board.map((p,i)=>({kind:p.toLowerCase(),i})).filter(m=>m.kind&&m.kind!=='k');
    if(men.some(m=>'qpr'.includes(m.kind)))return false;
    return men.length<2||men.every(m=>m.kind==='b')&&new Set(men.map(m=>(row(m.i)+col(m.i))%2)).size===1;
  }
  function result(s,moves,history){
    if(!moves.length)return check(s)?(s.turn==='w'?'黑方将死白方':'白方将死黑方'):'无子可动，和棋';
    if(insufficient(s))return '子力不足，和棋';
    if(s.half>=100)return '五十回合规则，和棋';
    const current=position(s,moves);
    if(history.filter(key=>key===current).length>=3)return '三次重复局面，和棋';
    return '';
  }
  function score(s,side){
    const points={p:100,n:315,b:330,r:500,q:900,k:0};
    let total=0;
    for(let i=0;i<64;i++){
      const p=s.board[i];if(!p)continue;
      const kind=p.toLowerCase(),center=7-Math.abs(3.5-col(i))-Math.abs(3.5-row(i));
      const bonus=kind==='p'?(who(p)==='w'?6-row(i):row(i)-1)*6:kind==='k'?-center:center*4;
      total+=(points[kind]+bonus)*(who(p)===side?1:-1);
    }
    return total;
  }
  function opponent(s,moves){
    let best=-Infinity,choice=null;
    for(const move of moves){
      const next=advance(s,move),reply=legal(next);
      if(!reply.length&&check(next))return move;
      let worst=reply.length?Infinity:0;
      for(const answer of reply){
        worst=Math.min(worst,score(advance(next,answer),s.turn));
        if(worst<best-35)break;
      }
      const value=worst+(move.castle?28:0)+(check(next)?6:0)+Math.random()*5;
      if(value>best){best=value;choice=move;}
    }
    return choice;
  }
  const pieceName={k:'王',q:'后',b:'象',n:'马',r:'车',p:'兵'};
  const bodies={
    k:'M20 5H30M25 1V12M13 34C14 26 6 22 9 15Q12 10 20 15Q25 6 30 15Q38 10 41 15C44 22 36 26 37 34ZM14 26Q25 22 36 26',
    q:'M11 33L6 13L16 22L15 10L23 20L25 7L28 20L36 10L35 22L44 13L39 33ZM12 28Q25 24 38 28',
    b:'M15 34C17 29 9 24 15 15L25 5L35 15C41 24 33 29 35 34ZM30 11L23 21M16 28H34',
    n:'M11 34Q13 27 26 19L22 15L11 23L6 20Q11 10 20 8L19 3L29 7Q41 13 39 34ZM28 10Q36 17 35 27',
    r:'M13 34L16 19L10 15V6H17V11H22V6H28V11H33V6H40V15L34 19L37 34ZM16 19H34',
    p:'M14 34C20 29 20 24 20 21C11 15 16 6 25 6C34 6 39 15 30 21C30 24 30 29 36 34ZM19 22H31',
  };
  function piece(p){
    const kind=p.toLowerCase(),white=who(p)==='w';
    return `<svg viewBox="0 0 50 50" aria-hidden="true" fill="${white?'#fff5dc':'#26232b'}" stroke="${white?'#503c30':'#100f11'}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
      <path d="${bodies[kind]}"/>
      ${kind==='n'?'<circle cx="18" cy="12" r="1.4" fill="'+(white?'#31252a':'#eee')+'"/>':''}
      ${kind==='q'?[[6,12],[15,9],[25,6],[36,9],[44,12]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.4"/>`).join(''):''}
      <path d="M12 33H38L40 38H10ZM10 38H40L43 44H7Z"/>
      <path d="M13 35H36M11 40H38" stroke="${white?'white':'#aaa7a0'}" opacity=".62"/>
    </svg>`;
  }
  function recent(id){
    const all=read('games.recent',[]);save('games.recent',[id,...(Array.isArray(all)?all.filter(k=>k!==id):[])].slice(0,3));
  }
  function mountChess(root){
    const ui=frame(root,'chess',command('flip','翻转棋盘')+command('undo','悔棋')+command('new','新对局'),
      `<div class="ls-board-wrap"><div class="ls-board" aria-label="国际象棋棋盘"></div></div>
      <aside><div class="ls-tabs">${command('cpu','人机')}${command('local','双人')}</div>
      <div class="ls-turn" role="status"></div><small class="ls-help">先点棋子，再选择目标格。</small>
      <strong>棋谱</strong><div class="ls-moves"></div><small class="ls-rules">白方先行。三次重复局面或五十回合未吃子、未动兵时自动判和。</small></aside>
      <div class="ls-promote" hidden><section><strong>选择升变棋子</strong><div></div>${command('cancel','取消')}</section></div>`);
    const {q,b,actions:a}=ui,board=q('.ls-board'),log=q('.ls-moves'),modal=q('.ls-promote');
    const saved=read('leisure.chess',{});
    let cpu=saved?.cpu!==false,flip=false,states=[],picks=[],keys=[],moves=[],end='',focus=-1,promotion=[],timer=0;
    const state=()=>states.at(-1);
    function push(s){
      states.push(s);moves=legal(s);keys.push(position(s,moves));end=result(s,moves,keys);
    }
    push(chessStart());
    if(Array.isArray(saved?.moves))for(const item of saved.moves.slice(0,600)){
      const m=moves.find(m=>m.from===item?.from&&m.to===item?.to&&m.promote===item?.promote);
      if(!m||end)break;
      picks.push(m);push(advance(state(),m));
    }
    const saveGame=()=>save('leisure.chess',{cpu,moves:picks});
    function render(){
      const s=state(),last=picks.at(-1),inCheck=check(s),side=s.turn==='w'?'白方':'黑方';
      const visible=Array.from({length:64},(_,i)=>flip?63-i:i);
      board.innerHTML=visible.map((at,i)=>{
        const p=s.board[at],target=moves.find(m=>m.from===focus&&m.to===at);
        const cls=[(col(at)+row(at))%2?'dark':'light',focus===at?'chosen':'',
          target?(p||target.ep?'take':'possible'):'',last&&(last.from===at||last.to===at)?'last':'',
          inCheck&&p===(s.turn==='w'?'K':'k')?'checked':''].join(' ');
        return `<button data-ls="at" data-n="${at}" class="${cls}" aria-label="${nameOf(at)+(p?(who(p)==='w'?' 白':' 黑')+pieceName[p.toLowerCase()]:'')}">
          ${col(i)===0?'<small>'+(8-row(at))+'</small>':''}${row(i)===7?'<em>'+nameOf(at)[0]+'</em>':''}${p?piece(p):''}</button>`;
      }).join('');
      q('.ls-turn').innerHTML=piece(s.turn==='w'?'K':'k')+'<b>'+(end||(timer?'黑方思考中…':side+'走棋'+(inCheck?' · 被将军':'')))+'</b>';
      b('undo').disabled=!picks.length;b('cpu').setAttribute('aria-pressed',String(cpu));b('local').setAttribute('aria-pressed',String(!cpu));
      log.innerHTML=picks.map((m,i)=>{
        const p=states[i].board[m.from].toUpperCase(),capture=states[i].board[m.to]||m.ep;
        const notation=m.castle?(m.to>m.from?'O-O':'O-O-O'):(p==='P'?'':p)+nameOf(m.from)+(capture?'×':'–')+nameOf(m.to)+(m.promote?'='+m.promote.toUpperCase():'');
        return (i%2?'':'<small>'+(i/2+1)+'.</small>')+'<span>'+notation+(check(states[i+1])?'+':'')+'</span>';
      }).join('')||'<span>尚未走棋</span>';log.scrollTop=log.scrollHeight;
    }
    function schedule(){
      clearTimeout(timer);timer=0;focus=-1;modal.hidden=true;
      if(cpu&&state().turn==='b'&&!end)timer=setTimeout(()=>{if(!ui.disposed)play(opponent(state(),moves));},320);
      render();saveGame();
    }
    function play(m){if(!m)return;picks.push(m);push(advance(state(),m));schedule();}
    a.at=el=>{
      if(end||timer||!modal.hidden)return;
      const n=+el.dataset.n,targets=moves.filter(m=>m.from===focus&&m.to===n);
      if(targets.length===1)return play(targets[0]);
      if(targets.length){
        promotion=targets;modal.hidden=false;
        q('.ls-promote section div').innerHTML=targets.map((m,i)=>command('promote',piece(m.promote),'data-i="'+i+'" title="'+pieceName[m.promote.toLowerCase()]+'"')).join('');
        b('cancel').focus();return;
      }
      focus=focus!==n&&who(state().board[n])===state().turn?n:-1;render();
    };
    a.promote=el=>{if(!modal.hidden)play(promotion[+el.dataset.i]);};
    a.cancel=()=>{modal.hidden=true;};
    a.undo=()=>{
      if(!picks.length)return;
      do{states.pop();keys.pop();picks.pop();}while(cpu&&state().turn==='b'&&picks.length);
      moves=legal(state());end=result(state(),moves,keys);schedule();
    };
    a.cpu=()=>{cpu=true;schedule();};a.local=()=>{cpu=false;schedule();};
    a.flip=()=>{flip=!flip;render();};
    a.new=()=>{states=[];picks=[];keys=[];push(chessStart());schedule();};
    root.addEventListener('keydown',e=>{if(e.key==='Escape'){focus=-1;a.cancel();render();}});
    ui.cleanup.push(()=>clearTimeout(timer));recent('chess');schedule();
  }

  // Recursive descent over a deliberately small numeric grammar. Tokens never
  // become JavaScript source and only the listed unary functions can be called.
  const functions={sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,
    sqrt:Math.sqrt,abs:Math.abs,ln:Math.log,log:Math.log10,exp:Math.exp,round:Math.round,
    floor:Math.floor,ceil:Math.ceil,sign:Math.sign,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh};
  function parseExpression(raw){
    const text=raw.trim().toLowerCase().replace(/^y\s*=/,'').replaceAll('π',' pi ').replaceAll('−','-').replaceAll('×','*').replaceAll('÷','/');
    if(!text.trim()||text.length>180)throw Error('请输入不超过 180 个字符的函数。');
    const pattern=/\s+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z]+|[()+*/^%-]/gy;
    const tokens=[];
    for(let i=0;i<text.length;){
      const token=pattern.exec(text);
      if(!token)throw Error('无法识别第 '+(i+1)+' 个字符。');
      i=pattern.lastIndex;
      if(token[0].trim())tokens.push(token[0]);
    }
    let at=0;
    const peek=()=>tokens[at],eat=s=>peek()===s&&!!(++at);
    function group(){
      const expr=sum();
      if(!eat(')'))throw Error('缺少右括号。');
      return expr;
    }
    function atom(){
      if(eat('('))return group();
      if(eat('x'))return x=>x;
      if(eat('pi'))return ()=>Math.PI;
      if(eat('e'))return ()=>Math.E;
      const t=tokens[at++];
      if(Number.isFinite(Number(t)))return ()=>Number(t);
      if(t&&Object.hasOwn(functions,t)){
        if(!eat('('))throw Error('函数名后需要括号。');
        const a=group(),fn=functions[t];return x=>fn(a(x));
      }
      throw Error(t?'不支持“'+t+'”。':'缺少数字或变量。');
    }
    function unary(){
      if(eat('-')){const a=unary();return x=>-a(x);}
      if(eat('+'))return unary();
      const left=atom();
      if(eat('^')){const right=unary();return x=>left(x)**right(x);}
      return left;
    }
    function product(){
      let f=unary();
      while(true){
        const div=eat('/'),mod=!div&&eat('%');
        if(!div&&!mod&&!eat('*')&&peek()!=='('&&!/^[a-z]/.test(peek()||''))return f;
        const left=f,right=unary();
        f=div?x=>left(x)/right(x):mod?x=>left(x)%right(x):x=>left(x)*right(x);
      }
    }
    function sum(){
      let f=product();
      while(peek()==='+'||peek()==='-'){
        const left=f,plus=tokens[at++]==='+',right=product();
        f=plus?x=>left(x)+right(x):x=>left(x)-right(x);
      }
      return f;
    }
    const fn=sum();
    if(peek()!=null)throw Error('请检查运算符和括号。');
    return fn;
  }
  function tickSize(scale){
    const raw=75/scale,unit=10**Math.floor(Math.log10(raw));
    return [1,2,5,10].find(n=>unit*n>=raw)*unit;
  }
  function graph(root){
    const colors=['#0a84ff','#ff3c56','#13ae75','#ab64ef'];
    const ui=frame(root,'grapher',command('minus','−','title="缩小"')+command('plus','＋','title="放大"')+command('reset','还原视图')+command('save','导出 PNG'),
      `<aside><strong>函数</strong><div class="ls-formulas"></div>${command('add',icon('plus',15)+' 添加函数')}
      <label>示例</label><div class="ls-examples">${['x^2','sin(x)','1/x','sqrt(x)','exp(-x^2)','cos(2x)'].map(expr=>command('sample',expr)).join('')}</div>
      <details><summary>支持的运算</summary>变量 x，常量 π 和 e。三角函数使用弧度。<br>+ − × ÷ % ^ ( )<br>${Object.keys(functions).join(' · ')}</details></aside>
      <section><canvas tabindex="0" aria-label="函数图像，可拖动和缩放"></canvas><output>滚动缩放，拖动平移</output></section>`);
    const {q,b,actions:a}=ui,canvas=q('canvas'),ctx=canvas.getContext('2d'),fields=q('.ls-formulas');
    const stored=read('leisure.formulas',null);
    const lines=(Array.isArray(stored)&&stored.length?stored.slice(0,4):['sin(x)','0.15x^2-1']).map(value=>({value:String(value).slice(0,180)}));
    let selected=0,scale=50,cx=0,cy=0,drag=null,af=0;
    const format=value=>Math.abs(value)<1e-10?'0':Number(value.toPrecision(6)).toString();
    function draw(){
      af=0;
      const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h||ui.disposed)return;
      const dpi=Math.min(2,window.devicePixelRatio||1);
      canvas.width=Math.ceil(w*dpi);canvas.height=Math.ceil(h*dpi);ctx.scale(dpi,dpi);
      const dark=document.body.classList.contains('dark'),step=tickSize(scale);
      ctx.fillStyle=dark?'#1e2025':'#fff';ctx.fillRect(0,0,w,h);
      const ox=w/2-cx*scale,oy=h/2+cy*scale;
      const line=(x,y,r,s,color,width)=>{
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(r,s);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
      };
      ctx.font='11px Segoe UI';ctx.fillStyle=dark?'#c3c4ca':'#646874';
      for(const horizontal of [false,true]){
        const total=horizontal?h:w,origin=horizontal?oy:ox,dist=step*scale/5;
        const first=Math.ceil(-origin/dist),n=Math.ceil(total/dist)+2;
        for(let i=first;i<first+n;i++){
          const pixel=origin+i*dist;
          const color=!i?(dark?'#b0b2bc':'#656978'):i%5?(dark?'#2a2d32':'#f1f3f6'):(dark?'#444851':'#dce1ea');
          if(horizontal)line(0,pixel,w,pixel,color,!i?1.45:.9);
          else line(pixel,0,pixel,h,color,!i?1.45:.9);
          if(i%5===0){
            if(horizontal&&i)ctx.fillText(format(-i*step/5),clamp(ox+5,4,w-38),pixel-4);
            if(!horizontal)ctx.fillText(format(i*step/5),pixel+4,clamp(oy+14,11,h-4));
          }
        }
      }
      for(const [i,item] of lines.entries())if(item.fn){
        ctx.strokeStyle=colors[i];ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.beginPath();
        let prev=NaN;
        for(let px=0;px<=w;px++){
          const y=oy-item.fn((px-ox)/scale)*scale;
          if(!Number.isFinite(y)||Math.abs(y)>h*4){prev=NaN;continue;}
          const gap=Number.isFinite(prev)&&Math.abs(y-prev)>h/3&&Math.abs(oy-item.fn((px-.5-ox)/scale)*scale-(y+prev)/2)>h/5;
          if(!Number.isFinite(prev)||gap)ctx.moveTo(px,y);else ctx.lineTo(px,y);
          prev=y;
        }
        ctx.stroke();
      }
    }
    function schedule(){if(!af)af=requestAnimationFrame(draw);}
    function update(){
      for(const [i,item] of lines.entries()){
        const error=fields.children[i].querySelector('small');error.textContent='';item.fn=null;
        if(!item.value.trim())continue;
        try{item.fn=parseExpression(item.value);}catch(e){error.textContent=e.message;}
      }
      save('leisure.formulas',lines.map(l=>l.value));schedule();
    }
    function render(){
      fields.innerHTML=lines.map((l,i)=>`<div style="--curve:${colors[i]}"><label>y = <input aria-label="函数 ${i+1}" maxlength="180" spellcheck="false" value="${esc(l.value)}"></label>${command('erase','×','data-i="'+i+'" title="删除函数"')}<small></small></div>`).join('');
      [...fields.querySelectorAll('input')].forEach((el,i)=>{
        el.onfocus=()=>{selected=i;};el.oninput=()=>{lines[i].value=el.value;update();};
      });
      b('add').disabled=lines.length>=4;update();
    }
    function zoom(factor,x=canvas.clientWidth/2,y=canvas.clientHeight/2){
      const next=clamp(scale*factor,.005,50000);
      cx+=(x-canvas.clientWidth/2)*(1/scale-1/next);cy-=(y-canvas.clientHeight/2)*(1/scale-1/next);
      scale=next;schedule();
    }
    canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(-clamp(e.deltaY,-200,200)*.002),e.offsetX,e.offsetY);};
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,cx,cy};};
    canvas.onlostpointercapture=()=>{drag=null;};
    canvas.onpointermove=e=>{
      if(drag){cx=drag.cx-(e.clientX-drag.x)/scale;cy=drag.cy+(e.clientY-drag.y)/scale;schedule();}
      const x=cx+(e.offsetX-canvas.clientWidth/2)/scale;
      q('output').textContent='x = '+format(x)+'　'+lines.map((l,i)=>{
        const value=l.fn?.(x);return Number.isFinite(value)?'y'+(i+1)+' = '+format(value):'';
      }).filter(Boolean).join('　');
    };
    a.plus=()=>zoom(1.38);a.minus=()=>zoom(1/1.38);a.reset=()=>{scale=50;cx=cy=0;schedule();};
    a.add=()=>{if(lines.length<4){selected=lines.push({value:''})-1;render();fields.children[selected].querySelector('input').focus();}};
    a.erase=el=>{lines.splice(+el.dataset.i,1);if(!lines.length)lines.push({value:''});selected=0;render();};
    a.sample=el=>{lines[selected].value=el.textContent;render();};
    a.save=()=>canvas.toBlob(blob=>{
      if(!blob||ui.disposed)return;
      const link=document.createElement('a');link.download='Grapher.png';link.href=URL.createObjectURL(blob);
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    });
    const resize=new ResizeObserver(schedule);resize.observe(canvas);
    const theme=new MutationObserver(schedule);theme.observe(document.body,{attributes:true,attributeFilter:['class']});
    ui.cleanup.push(()=>{resize.disconnect();theme.disconnect();cancelAnimationFrame(af);});render();
  }

  function lights(board,cell){
    const x=cell%5,y=Math.floor(cell/5),result=board.slice();
    for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=x+dx,ny=y+dy;if(nx>=0&&ny>=0&&nx<5&&ny<5)result[ny*5+nx]^=1;
    }
    return result;
  }
  function shuffle(items){
    for(let i=items.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];
    }
    return items;
  }
  function games(root){
    const ui=frame(root,'games',command('home','游戏中心')+command('again','重新开始'),'<div class="ls-game-view"></div>');
    const {q,b,actions:a}=ui,view=q('.ls-game-view');
    const library={
      chess:['国际象棋','挑战电脑或与朋友轮流对弈。','chess'],
      glow:['星灯','切换十字相邻的灯，点亮整片星空。','glow'],
      pairs:['记忆花园','翻开图案，找到八组相同的卡片。','pairs'],
    };
    let active='',board=[],steps=0,timer=0,flipped=[],matches=new Set(),hints=new Set(),won=false;
    function stop(){clearTimeout(timer);timer=0;}
    function home(){
      stop();active='';b('again').hidden=b('home').hidden=true;
      const saved=read('games.recent',[]),recentIds=Array.isArray(saved)?saved.filter(k=>Object.hasOwn(library,k)):[];
      view.innerHTML=`<div class="ls-game-top"><div><strong>游戏中心</strong><p>在这台电脑上玩</p></div>${leisureIcon('games')}</div>
        ${recentIds.length?'<h3>最近游玩</h3><div class="ls-quick">'+recentIds.map(id=>command('launch',library[id][0],'data-id="'+id+'"')).join('')+'</div>':''}
        <h3>所有游戏</h3><div class="ls-cards">${Object.entries(library).map(([id,[label,detail,glyph]])=>{
          const best=read('games.best.'+id,0);
          return `<button data-ls="launch" data-id="${id}"><i>${leisureIcon(glyph)}</i><strong>${label}</strong><span>${detail}</span><b>${best?'最佳 '+Number(best)+' 步':'开始游戏'}</b></button>`;
        }).join('')}</div>`;
    }
    const symbols=['☀','◆','✿','▲','♣','♥','★','●'];
    function paint(){
      const glow=active==='glow';
      won=glow?board.every(Boolean):matches.size===16;
      const previous=+read('games.best.'+active,0);
      if(won&&(!previous||steps<previous))save('games.best.'+active,steps);
      q('.ls-counter').textContent=(won?'挑战成功　':'')+steps+' 步'+(previous?'　最佳 '+(won?Math.min(previous,steps):previous)+' 步':'');
      q('.ls-puzzle').innerHTML=board.map((n,i)=>{
        const visible=flipped.includes(i)||matches.has(i);
        const label=glow?(n?'亮':'暗'):visible?symbols[n]:'未翻开';
        const content=glow?'<i></i>':visible?symbols[n]:'?';
        return command('play',content,`data-i="${i}" aria-label="第 ${i+1} 格，${label}" class="${glow?n?'lit':'':matches.has(i)?'paired':visible?'flipped':''}"`);
      }).join('');
      b('hint').hidden=!glow||won;b('continue').hidden=!won;
    }
    function start(id){
      stop();if(!library[id])return;
      recent(id);
      if(id==='chess'){home();openApp('chess');return;}
      active=id;steps=0;flipped=[];matches.clear();won=false;hints.clear();
      if(id==='glow'){
        board=Array(25).fill(1);
        for(const cell of shuffle(Array.from({length:25},(_,i)=>i)).slice(0,8)){
          board=lights(board,cell);hints.add(cell);
        }
        if(board.every(Boolean)){board=lights(board,0);hints=new Set([0]);}
      }else board=shuffle(Array.from({length:16},(_,i)=>i%8));
      b('again').hidden=b('home').hidden=false;
      view.innerHTML=`<section class="ls-game-play"><div><h2>${library[id][0]}</h2><p>${library[id][1]}</p><strong class="ls-counter"></strong>
        ${command('hint','提示下一步')}${command('continue','再玩一次')}</div><div class="ls-puzzle ls-${id}"></div></section>`;
      paint();
    }
    a.home=home;a.launch=el=>start(el.dataset.id);a.again=a.continue=()=>start(active);
    a.hint=()=>{const i=hints.values().next().value;q('.ls-puzzle').children[i]?.classList.add('hint');};
    a.play=el=>{
      if(won||timer)return;
      const i=+el.dataset.i;
      if(active==='glow'){
        board=lights(board,i);steps++;
        if(hints.has(i))hints.delete(i);else hints.add(i);
      }else{
        if(matches.has(i)||flipped.includes(i))return;
        flipped.push(i);
        if(flipped.length===2){
          steps++;
          if(board[flipped[0]]===board[i]){for(const n of flipped)matches.add(n);flipped=[];}
          else timer=setTimeout(()=>{timer=0;flipped=[];paint();},720);
        }
      }
      paint();
    };
    ui.cleanup.push(stop);root.goto=game=>Object.hasOwn(library,game)?start(game):home();home();
  }

  function decodeText(bytes){
    const data=new Uint8Array(bytes);
    if(data[0]===255&&data[1]===254)return new TextDecoder('utf-16le').decode(data);
    if(data[0]===254&&data[1]===255)return new TextDecoder('utf-16be').decode(data);
    if(data.includes(0))throw Error('请选择纯文本文件。');
    try{return new TextDecoder('utf-8',{fatal:true}).decode(data);}
    catch{return new TextDecoder('gb18030').decode(data);}
  }
  function textPages(value,size=1200){
    size=Math.max(2,Math.trunc(size)||1200);
    const pages=[];
    for(let start=0;start<value.length;){
      let end=Math.min(start+size,value.length);
      if(end<value.length){
        const line=value.lastIndexOf('\n',end-1);
        if(line>start+size*.6)end=line+1;
        if(/[\uD800-\uDBFF]/.test(value[end-1]))end=end-start===1?end+1:end-1;
      }
      pages.push(value.slice(start,end));start=end;
    }
    return pages;
  }
  function highlight(text,query){
    if(!query)return esc(text);
    const lower=text.toLowerCase(),needle=query.toLowerCase();
    let at=0,html='',n;
    while((n=lower.indexOf(needle,at))!==-1){
      html+=esc(text.slice(at,n))+'<mark>'+esc(text.slice(n,n+query.length))+'</mark>';
      at=n+query.length;
    }
    return html+esc(text.slice(at));
  }
  function openBooks(){
    return new Promise((ok,fail)=>{
      const req=indexedDB.open('nearlyMacBooks',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('library',{keyPath:'id'});
      req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);req.onblocked=()=>fail(Error('资料库暂时不可用。'));
    });
  }
  function bookStore(db,method,value){
    if(!db)return Promise.reject(Error('本机图书资料库不可用。'));
    return new Promise((ok,fail)=>{
      const tx=db.transaction('library',method==='getAll'?'readonly':'readwrite');
      const shelf=tx.objectStore('library'),req=method==='getAll'?shelf.getAll():shelf[method](value);
      tx.oncomplete=()=>ok(req.result);tx.onabort=()=>fail(tx.error||Error('无法更新资料库。'));
    });
  }
  function readBase64(blob){
    return new Promise((ok,fail)=>{
      const reader=new FileReader();reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>fail(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  function books(root){
    const ui=frame(root,'books',command('shelf','书库')+command('import','导入图书…')+command('theme','阅读主题')+command('less','A−')+command('more','A+'),
      `<input hidden multiple type="file" accept=".txt,.md,.pdf"><section class="ls-library"></section>
       <section class="ls-reader" hidden>
        <div class="ls-find"><strong></strong><input type="search" aria-label="在本书中查找" placeholder="查找书中文字">
          <small></small>${command('match','下一处')}${command('mark','添加书签')}${command('marks','书签')}</div>
        <div class="ls-reading"><article tabindex="0"></article><aside hidden></aside></div>
        <div class="ls-pages">${command('prev','上一页')}<label>第 <input type="number" min="1" aria-label="页码"> / <span></span> 页</label>${command('next','下一页')}</div>
       </section><div class="ls-book-note" role="status"></div>`);
    const {q,b,actions:a,owner}=ui,picker=q('[type=file]'),shelf=q('.ls-library'),reader=q('.ls-reader'),
      article=q('article'),marks=q('.ls-reading aside'),number=q('.ls-pages input'),search=q('.ls-find input');
    let db,library=[],book=null,pages=[],pdf='',index=0,count=1,token=0,metadata,removing='',matches=[],timer=0;
    let font=clamp(Number(read('books.font',18))||18,13,32),theme=+read('books.theme',0)||0;
    function note(value){if(!ui.disposed)q('.ls-book-note').textContent=String(value?.message||value);}
    const progressKey=id=>'books.progress.'+id;
    function progress(id){
      const source=read(progressKey(id),{})||{};
      const count=Number.isSafeInteger(source.count)&&source.count>0?source.count:0;
      return {
        count,page:clamp(Math.trunc(source.page)||0,0,Math.max(0,count-1)),
        opened:Number(source.opened)||0,
        marks:Array.isArray(source.marks)?source.marks.filter(i=>Number.isSafeInteger(i)&&i>=0&&i<count):[],
      };
    }
    function remember(){
      if(!book||ui.disposed)return;
      metadata.page=index;metadata.count=count;metadata.opened=Date.now();
      save(progressKey(book.id),metadata);
    }
    function style(){
      reader.dataset.theme=theme;article.style.fontSize=font+'px';article.style.setProperty('--paper-scale',font/18);
      save('books.font',font);save('books.theme',theme);
    }
    function showShelf(){
      clearTimeout(timer);token++;book=null;pages=[];pdf='';article.innerHTML='';reader.hidden=true;shelf.hidden=false;
      for(const key of ['shelf','theme','less','more'])b(key).hidden=true;
      const all=library.map(item=>({...item,meta:progress(item.id)})).sort((a,b)=>(b.meta.opened||b.added)-(a.meta.opened||a.added));
      shelf.innerHTML=`<h2>书库</h2>${all.length?'<div class="ls-shelf">'+all.map(item=>{
        const {id,title,meta,kind}=item,percent=meta.count?Math.round((meta.page+1)*100/meta.count):0;
        return `<div><button data-ls="read" data-id="${id}" title="${esc(title)}">
          <i style="--cover:${item.color}"><bdi>${esc(title)}</bdi><small>${kind.toUpperCase()}</small></i>
          <strong>${esc(title)}</strong><small>${meta.count?percent+'% · 第 '+(meta.page+1)+' 页':'尚未阅读'}</small></button>
          ${removing===id?command('confirm','确认从书库移除','data-id="'+id+'"')+command('cancel','取消'):command('remove','移除','data-id="'+id+'"')}</div>`;
      }).join('')+'</div>':`<div class="ls-book-empty">${leisureIcon('books')}<strong>导入你的第一本书</strong><span>支持 TXT、Markdown 和 PDF。图书和阅读进度保存在本机。</span>${command('import','选取文件…')}</div>`}`;
      note(library.length+' 本图书　移除图书不会删除原文件。');
    }
    function drawMarks(){
      marks.innerHTML='<strong>书签</strong>'+([...metadata.marks].sort((a,b)=>a-b).map(n=>
        command('jump','第 '+(n+1)+' 页','data-i="'+n+'"')).join('')||'<p>还没有书签</p>');
      const marked=metadata.marks.includes(index);
      b('mark').textContent=marked?'移除书签':'添加书签';
      b('mark').setAttribute('aria-pressed',String(marked));
    }
    async function page(n){
      if(!book)return;
      const version=++token;
      const requested=clamp(Math.trunc(n)||0,0,count-1);
      try{
        if(pdf){
          article.textContent='正在读取页面…';
          const result=await rpc('creative.pdf',{data:pdf,page:requested});
          if(version!==token||ui.disposed)return;
          count=result.pages;
          const image=document.createElement('img');image.alt='第 '+(requested+1)+' 页';image.src='data:image/png;base64,'+result.data;
          article.replaceChildren(image);
        }else article.innerHTML=highlight(pages[requested],search.value.trim());
        index=requested;number.value=index+1;number.max=count;q('.ls-pages span').textContent=count;
        b('prev').disabled=!index;b('next').disabled=index>=count-1;
        article.scrollTop=article.scrollLeft=0;
        article.querySelector('mark')?.scrollIntoView({block:'center'});
        remember();drawMarks();
        note(pdf?'PDF 逐页预览。此格式不支持文本查找。':'方向键翻页　Ctrl + F 查找　Ctrl + D 添加或移除书签');
      }catch(e){if(version===token&&!ui.disposed){article.textContent='无法读取这一页。';note(e);}}
    }
    async function open(item){
      const epoch=++token;
      note('正在打开图书…');
      const binary=item.kind==='pdf';
      const data=binary?await readBase64(item.file):decodeText(await item.file.arrayBuffer());
      if(ui.disposed||token!==epoch)return;
      pdf=binary?data:'';pages=binary?[]:textPages(data);
      if(!binary&&!pages.length){note('没有可阅读的文字。');return;}
      book=item;metadata=progress(item.id);matches=[];index=0;
      count=pdf?Math.max(1,metadata.count||1):pages.length;
      shelf.hidden=true;reader.hidden=false;marks.hidden=true;
      search.hidden=b('match').hidden=binary;search.value='';q('.ls-find small').textContent='';
      q('.ls-find strong').textContent=item.title;
      for(const key of ['shelf','theme','less','more'])b(key).hidden=false;
      style();await page(metadata.page||0);
    }
    a.shelf=showShelf;
    a.import=()=>picker.click();
    picker.onchange=async()=>{
      const files=Array.from(picker.files);picker.value='';let skipped=0,reason='';
      b('import').disabled=true;
      for(const file of files){
        if(ui.disposed)return;
        const kind=file.name.split('.').pop().toLowerCase();
        if(!['pdf','txt','md'].includes(kind)||!file.size||file.size>(kind==='pdf'?16:8)*1048576){skipped++;reason='仅支持 16 MiB 以内的 PDF 或 8 MiB 以内的纯文本。';continue;}
        if(library.some(i=>i.file.name===file.name&&i.file.size===file.size&&i.file.lastModified===file.lastModified)){skipped++;reason='重复文件已跳过。';continue;}
        const item={id:crypto.randomUUID(),file,kind,title:file.name.replace(/\.[^.]+$/,''),added:Date.now(),
          color:['#2c6279','#703b54','#33705e','#634a86','#a95633'][library.length%5]};
        try{await bookStore(db,'put',item);library.push(item);}catch(e){skipped++;reason=e.message;}
      }
      if(ui.disposed)return;
      b('import').disabled=false;showShelf();note('已导入 '+(files.length-skipped)+' 本。'+(skipped?'跳过 '+skipped+' 本。'+reason:''));
    };
    a.read=el=>open(library.find(i=>i.id===el.dataset.id));
    a.remove=el=>{removing=el.dataset.id;showShelf();};a.cancel=()=>{removing='';showShelf();};
    a.confirm=async el=>{
      const id=el.dataset.id;if(id!==removing)return;
      await bookStore(db,'delete',id);library=library.filter(i=>i.id!==id);removing='';
      localStorage.removeItem(progressKey(id));if(!ui.disposed)showShelf();
    };
    a.prev=()=>page(index-1);a.next=()=>page(index+1);a.jump=el=>page(+el.dataset.i);
    number.onchange=()=>page(+number.value-1);
    a.theme=()=>{theme=(theme+1)%3;style();};
    a.more=()=>{font=Math.min(32,font+2);style();};a.less=()=>{font=Math.max(13,font-2);style();};
    a.marks=()=>{marks.hidden=!marks.hidden;};
    a.mark=()=>{
      if(!book)return;
      const pos=metadata.marks.indexOf(index);
      if(pos<0)metadata.marks.push(index);else metadata.marks.splice(pos,1);
      remember();drawMarks();
    };
    let matchIndex=0;
    function find(){
      const term=search.value.trim().toLowerCase();matches=[];matchIndex=0;
      if(term)for(const [i,p] of pages.entries())if(p.toLowerCase().includes(term))matches.push(i);
      q('.ls-find small').textContent=term?matches.length+' 页':'';
      page(matches[0]??index);
    }
    search.oninput=()=>{clearTimeout(timer);matches=[];timer=setTimeout(find,140);};
    search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)a.match();};
    a.match=()=>{
      clearTimeout(timer);
      if(!matches.length)return find();
      matchIndex=(matchIndex+1)%matches.length;page(matches[matchIndex]);
    };
    root.addEventListener('keydown',e=>{
      if(!book||e.isComposing)return;
      if(e.ctrlKey&&e.key.toLowerCase()==='f'&&!pdf){e.preventDefault();search.focus();return;}
      if(e.ctrlKey&&e.key.toLowerCase()==='d'){e.preventDefault();a.mark();return;}
      if(e.target.closest('input'))return;
      if(e.key==='ArrowRight')a.next();if(e.key==='ArrowLeft')a.prev();
    });
    ui.cleanup.push(()=>{clearTimeout(timer);token++;db?.close();});
    b('import').disabled=true;note('正在读取本机书库…');
    (async()=>{
      try{
        db=await openBooks();if(ui.disposed){db.close();return;}
        library=await bookStore(db,'getAll');if(ui.disposed)return;
        b('import').disabled=false;showShelf();
      }catch{note('无法读取本机书库，请检查 WebView2 存储权限。');}
    })();
  }

  // Compact offline glossary. Imported entries replace only matching local words.
  const glossary=`apple 苹果；苹果树|book 书；预订|bookmark 书签；收藏网页|library 图书馆；资料库|read 阅读；读出|write 写；编写|letter 字母；信件|word 单词；话语|dictionary 词典；字典|example 示例；例子|meaning 意思；意义|language 语言；表达方式|translate 翻译；转化|learn 学习；得知|study 学习；研究；书房|school 学校|teacher 老师；教师|student 学生|question 问题；询问|answer 回答；答案|story 故事；叙述|paper 纸；论文；试卷|pencil 铅笔|pen 钢笔；笔|page 页；页面|chapter 章节|novel 小说；新颖的|poem 诗|history 历史；历史记录|science 科学|art 艺术；美术|music 音乐|game 游戏；比赛|chess 国际象棋|puzzle 谜题；智力游戏|hello 你好；喂|welcome 欢迎；受欢迎的|thanks 谢谢；感谢|please 请；使满意|sorry 抱歉的；遗憾的|goodbye 再见|friend 朋友|family 家人；家庭|home 家；主页|house 房屋；住宅|room 房间；空间|door 门|window 窗户；窗口|desk 书桌；办公桌|chair 椅子；主持人|table 桌子；表格|kitchen 厨房|bedroom 卧室|bathroom 浴室；洗手间|food 食物|water 水；浇水|tea 茶|coffee 咖啡|milk 牛奶|bread 面包|rice 米；米饭|fruit 水果；成果|breakfast 早餐|lunch 午餐|dinner 晚餐；正餐|restaurant 餐馆|shop 商店；购物|price 价格；代价|money 钱；货币|cash 现金|card 卡片；卡|ticket 票；入场券|travel 旅行；行进|trip 短途旅行；绊倒|hotel 酒店；旅馆|airport 机场|flight 航班；飞行|station 车站；站点|train 火车；训练|bus 公共汽车；总线|car 汽车|map 地图；映射|street 街道|city 城市|country 国家；乡村|road 道路；公路|park 公园；停车|left 左边；剩下的|right 右边；正确的；权利|north 北方|south 南方|east 东方|west 西方|weather 天气|temperature 温度；体温|rain 雨；下雨|snow 雪；下雪|wind 风；缠绕|cloud 云；云端|sun 太阳；阳光|moon 月亮；月球|star 星星；明星|sky 天空|earth 地球；土壤|sea 海洋|river 河流|mountain 山；山脉|forest 森林|flower 花；开花|tree 树；树状结构|bird 鸟|cat 猫|dog 狗|time 时间；次数|clock 时钟|watch 手表；观看|timer 计时器|date 日期；约会|day 一天；白天|night 夜晚|morning 早晨|afternoon 下午|evening 傍晚；晚上|today 今天|tomorrow 明天|yesterday 昨天|week 星期；周|month 月份|year 年|hour 小时|minute 分钟；微小的|second 秒；第二个|calendar 日历；日程表|holiday 假期；节日|meeting 会议；会面|work 工作；作品；运作|job 工作；任务|office 办公室；办事处|project 项目；计划|plan 计划；方案|report 报告；汇报|idea 想法；主意|design 设计；图案|color 颜色；着色|red 红色|blue 蓝色|green 绿色；环保的|black 黑色|white 白色|bright 明亮的；聪明的|dark 黑暗的；深色的|light 光；浅色的；轻的|beautiful 美丽的；出色的|happy 快乐的；满意的|good 好的；有益的|bad 不好的；坏的|fast 快的；快速地|slow 缓慢的；减慢|easy 容易的；轻松的|hard 困难的；坚硬的|new 新的；新近的|old 老的；旧的|large 大的；大量的|small 小的；少量的|long 长的；长久的|short 短的；简短的|begin 开始；着手|end 结束；末端|help 帮助；援助|find 寻找；发现|look 看；外观|see 看见；理解|listen 听；倾听|speak 说话；演讲|think 思考；认为|know 知道；认识|make 制作；使得|do 做；执行|go 去；前往|come 来；到达|give 给；给予|take 拿；带走|keep 保留；保持|put 放置；表达|get 得到；变得|need 需要；需求|want 想要；需要|wait 等待；等候|try 尝试；试用|use 使用；用途|show 显示；展览|hide 隐藏；躲藏|change 改变；零钱|move 移动；搬迁|turn 转动；轮次|play 播放；玩；演奏|stop 停止；车站|pause 暂停；停顿|start 开始；启动|finish 结束；完成|complete 完整的；完成|continue 继续；延续|free 自由的；免费的；空闲的|safe 安全的；保险箱|important 重要的|computer 计算机；电脑|desktop 桌面；台式电脑|laptop 笔记本电脑|keyboard 键盘|mouse 鼠标；老鼠|screen 屏幕；筛选|monitor 显示器；监控|display 显示；显示器|resolution 分辨率；解决方案；决心|brightness 亮度|volume 音量；体积；卷|memory 内存；记忆|processor 处理器|storage 储存空间；存储|disk 磁盘|drive 驱动器；驾驶|file 文件；归档|folder 文件夹|path 路径；小路|directory 目录；名录|document 文稿；文档|application 应用程序；申请|software 软件|hardware 硬件|system 系统；体系|settings 设置；环境|preferences 偏好设置；喜好|account 账户；说明|password 密码；口令|permission 权限；许可|privacy 隐私；私密性|security 安全；保障|network 网络；建立联系|internet 互联网|wireless 无线的|connect 连接；联系|disconnect 断开连接|server 服务器；服务员|website 网站|browser 浏览器|address 地址；演讲；处理|link 链接；联系|search 搜索；查找|download 下载|upload 上传|install 安装|update 更新；最新消息|upgrade 升级；提升|restart 重新启动|power 电源；力量；幂|battery 电池|charge 充电；收费；指控|camera 相机；摄像头|microphone 麦克风|speaker 扬声器；演讲者|sound 声音；听起来|image 图像；形象|picture 图片；描绘|photo 照片|video 视频；录像|audio 音频；声音|record 录制；记录|preview 预览；预演|edit 编辑；修改|copy 复制；副本|cut 剪切；切割|paste 粘贴；糊状物|delete 删除|undo 撤销；解开|redo 重做|save 存储；保存；节约|open 打开；开放的|close 关闭；靠近的|select 选择；选定|confirm 确认；证实|cancel 取消；撤销|refresh 刷新；使恢复精神|import 导入；进口|export 导出；出口|share 分享；共享|print 打印；印刷|scan 扫描；浏览|backup 备份；后援|restore 恢复；还原|shortcut 快捷方式；捷径|icon 图标；偶像|toolbar 工具栏|menu 菜单|dock 程序坞；码头；停靠|wallpaper 墙纸；壁纸|theme 主题；主旨|notification 通知；提醒|message 信息；消息|mail 邮件；邮寄|contact 联系人；接触|note 备注；笔记；音符|reminder 提醒事项|code 代码；编码|program 程序；节目|function 函数；功能|variable 变量；可变的|algorithm 算法|data 数据；资料|database 数据库|error 错误；误差|debug 调试；排错|test 测试；试验|version 版本|format 格式；排版|size 大小；尺寸|speed 速度|quality 质量；品质|graph 图形；图表|chart 图表；绘制图表|number 数字；号码|value 值；价值|space 空间；空格；太空`;
  function entries(value){
    const map=new Map();
    for(const row of value){
      if(!Array.isArray(row)||typeof row[0]!=='string'||typeof row[1]!=='string')continue;
      const word=row[0].trim(),meaning=row[1].trim();
      if(word&&meaning&&word.length<=120&&meaning.length<=2400)map.set(word.toLowerCase(),[word,meaning]);
    }
    return map;
  }
  function importWords(raw){
    const text=raw.trim();
    if(/^[\[{]/.test(text)){
      const data=JSON.parse(text);
      if(Array.isArray(data))return entries(data.map(v=>Array.isArray(v)?v:[v?.word,v?.definition||v?.meaning]));
      return entries(Object.entries(data));
    }
    return entries(text.split(/\r?\n/).map(line=>{
      const at=line.search(/[\t,，]/);return at<1?[]:[line.slice(0,at),line.slice(at+1)];
    }));
  }
  function dictionary(root){
    const local=entries(glossary.split('|').map(v=>{const cut=v.indexOf(' ');return [v.slice(0,cut),v.slice(cut+1)];}));
    const stored=read('dictionary.imports',[]);
    let imported=entries(Array.isArray(stored)?stored:[]),dictionary=new Map([...local,...imported]);
    const fav=read('dictionary.stars',[]),stars=new Set(Array.isArray(fav)?fav:[]);
    const ui=frame(root,'dictionary',command('all','全部')+command('favorite','收藏')+command('import','导入词表…'),
      `<div class="ls-dict-search">${icon('search',17)}<input type="search" placeholder="查找英文单词或中文释义" aria-label="查找单词"><span></span></div>
        <aside></aside><article></article><input type="file" accept=".txt,.tsv,.csv,.json" hidden>
        <div class="ls-dict-foot">支持 TXT、TSV、CSV 和 JSON。文本词表每行一词，用制表符或逗号分隔词条与释义。</div>`);
    const {q,b,actions:a}=ui,search=q('[type=search]'),file=q('[type=file]'),list=q('aside'),article=q('article');
    let shown=[],selected='apple',favorites=false,phrase='';
    function definition(){
      for(const row of list.children)row.setAttribute('aria-pressed',String(shown[+row.dataset.i]===selected));
      if(!selected){
        article.innerHTML=`<div class="ls-blank">${leisureIcon('dictionary')}<strong>${favorites?'没有匹配的收藏词条':'本地词库中没有此词'}</strong>
          <p>可导入你自己的词表，或换个关键词试试。</p></div>`;return;
      }
      const [word,meaning]=dictionary.get(selected);
      article.innerHTML=`<div class="ls-headword"><h2><bdi>${highlight(word,phrase)}</bdi></h2>
        ${command('star',icon('star',21),'aria-pressed="'+stars.has(selected)+'" title="'+(stars.has(selected)?'取消收藏':'收藏')+'"')}</div>
        <small>${imported.has(selected)?'我的词表':'内置英汉词库'}</small><h3>释义</h3><div>${highlight(meaning,phrase)}</div>`;
    }
    function filter(){
      phrase=search.value.trim().slice(0,120);
      const term=phrase.toLowerCase();
      const rank=k=>k===term?0:k.startsWith(term)?1:k.includes(term)?2:3;
      shown=[...dictionary.keys()].filter(k=>(!favorites||stars.has(k))&&(k.includes(term)||dictionary.get(k)[1].toLowerCase().includes(term)))
        .sort((a,b)=>rank(a)-rank(b)||a.localeCompare(b,'zh-CN'));
      if(term||!shown.includes(selected))selected=shown[0];
      q('.ls-dict-search span').textContent=shown.length+' 个词条';
      list.innerHTML=shown.map((key,i)=>command('word','<bdi>'+esc(dictionary.get(key)[0])+'</bdi>'+(stars.has(key)?icon('star',13):''),'data-i="'+i+'"')).join('');
      b('all').setAttribute('aria-pressed',String(!favorites));b('favorite').setAttribute('aria-pressed',String(favorites));
      definition();list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    }
    a.word=el=>{selected=shown[+el.dataset.i];definition();article.scrollTop=0;};
    a.star=()=>{
      if(!selected)return;
      if(stars.has(selected))stars.delete(selected);else stars.add(selected);
      save('dictionary.stars',[...stars]);const keep=selected;filter();
      if(shown.includes(keep)){selected=keep;definition();}
    };
    a.all=()=>{favorites=false;filter();};a.favorite=()=>{favorites=true;filter();};
    a.import=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];file.value='';if(!f)return;
      try{
        if(f.size>1048576)throw Error('词表文件不能超过 1 MiB。');
        const additions=importWords(decodeText(await f.arrayBuffer()));
        if(ui.disposed)return;
        if(!additions.size)throw Error('未找到有效词条，请检查文件格式。');
        const next=new Map([...imported,...additions]);
        if(next.size>5000)throw Error('本地导入词表最多保留 5,000 个词条。');
        if(!save('dictionary.imports',[...next.values()]))return;
        imported=next;dictionary=new Map([...local,...imported]);search.value='';favorites=false;
        selected=additions.keys().next().value;filter();toast('已导入 '+additions.size+' 个词条。');
      }catch(e){if(!ui.disposed)toast(e.message||e);}
    };
    search.oninput=filter;
    search.onkeydown=e=>{
      if(!shown.length||!['ArrowDown','ArrowUp'].includes(e.key))return;
      e.preventDefault();selected=shown[clamp(shown.indexOf(selected)+(e.key==='ArrowDown'?1:-1),0,shown.length-1)];
      definition();list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    };
    root.goto=word=>{if(typeof word==='string'){search.value=word;filter();}};
    filter();
  }

  let graphic=0;
  function leisureIcon(id){
    const uid='leisure-'+(++graphic)+'-',defs=[];
    function grad(colors,orb=false){
      const name=uid+defs.length,tag=orb?'radialGradient':'linearGradient';
      const stops=colors.split(' ').map((color,i,all)=>`<stop offset="${i/(all.length-1)}" stop-color="#${color}"/>`).join('');
      defs.push(`<${tag} id="${name}" ${orb?'cx=".32" cy=".2" r=".8"':'x2=".05" y2="1"'}>${stops}</${tag}>`);
      return 'url(#'+name+')';
    }
    const rect=(x,y,w,h,r,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
    const plate=colors=>rect(5,5,90,90,22,grad(colors))+'<path d="M12 12Q18 6 30 6H69Q83 6 89 14" stroke="white" opacity=".58" fill="none"/>';
    const orb=(x,y,r,palette)=>`<circle cx="${x}" cy="${y}" r="${r}" opacity=".87" fill="${grad(palette,true)}"/>`;
    let body;
    if(id==='chess'){
      const wood=grad('f4cb92 e9ae70 c78142'),dark=grad('a16239 58311f 723622');
      body=plate('bb8b52 7f462d 4b2b1f')+rect(9,9,82,82,17,wood)+
        '<defs><clipPath id="'+uid+'s">'+rect(9,9,82,82,17,'white')+'</clipPath></defs><g clip-path="url(#'+uid+'s)">'+
        Array.from({length:36},(_,i)=>(i+Math.floor(i/6))%2?rect(9+i%6*82/6,9+Math.floor(i/6)*82/6,13.7,13.7,0,dark):'').join('')+'</g>'+
        '<g transform="translate(4 5) scale(1.84)"><path d="'+bodies.n+'" transform="translate(1 1)" stroke="#271909" stroke-width="3"/>'+
        '<path d="'+bodies.n+'" fill="'+grad('76828b 292832 17161a')+'" stroke="#110e12" stroke-linejoin="round"/>'+
        '<path d="M20 5L28 8Q39 14 38 32M9 19L16 13" fill="none" stroke="#fff9" stroke-width="1"/><circle cx="18" cy="12" r="1.2" fill="#121216"/>'+
        rect(10,32,30,4,1,'#242127')+rect(7,36,36,6,2,grad('645f65 1e1a20 090812'))+'</g>';
    }else if(id==='games'){
      body=plate('ffffff fafbff e0e7f2')+orb(36,38,25,'a6f6ff 34c9ff 0567ed')+
        orb(67,35,19,'ffdd9c ff973b f53548')+orb(62,63,26,'ffb6fa f449a8 7517d8')+orb(31,67,16,'fbffc4 b6f85b 25cb49');
    }else if(id==='grapher'){
      body=plate('323d52 162337 101727')+Array.from({length:9},(_,i)=>{
        const x=14+i*9;return `<path d="M14 ${x}H86M${x} 14V86" stroke="#c6def8" opacity=".23" stroke-width=".8"/>`;
      }).join('')+`<path d="M14 54H86M50 14V86" stroke="#fff" opacity=".8" stroke-width="2"/>
        <path d="M14 65C39 0 57 113 86 31" fill="none" stroke="#58f391" stroke-width="4" stroke-linecap="round"/>
        <path d="M16 21Q50 130 84 21" fill="none" stroke="#54beff" stroke-width="3.1" stroke-linecap="round"/>
        <circle cx="67" cy="65" r="4" fill="#ffe680"/>`;
    }else if(id==='books'){
      const pages=grad('ffffff fffef9 ffe3b5');
      body=plate('ffbc44 ff911c fd6104')+`<path d="M13 30Q31 24 50 34Q68 24 87 30V76Q69 69 50 79Q32 69 13 76Z" fill="#bc5309" opacity=".55"/>
        <path d="M14 27Q31 21 49 32V74Q30 64 14 71ZM86 27Q69 21 51 32V74Q70 64 86 71Z" fill="${pages}"/>
        <path d="M19 22Q35 18 49 31V68Q35 58 19 63ZM81 22Q65 18 51 31V68Q65 58 81 63Z" fill="white"/>
        <path d="M43 27L49 32V71L43 66ZM57 27L51 32V71L57 66Z" fill="#994306" opacity=".09"/>`;
    }else if(id==='dictionary'){
      body=rect(9,6,82,89,12,grad('69271d a23931 641817'))+rect(15,77,73,14,6,grad('e8cea7 fff7dc b2a18b fcf4d7'))+
        '<path d="M60 83H72V99L66 95L60 99Z" fill="#e94a29"/>'+rect(9,4,82,79,10,grad('e45447 bd2e27 881720'))+
        rect(19,5,4,77,2,'#83171388')+rect(24,5,1.3,76,.6,'#ffd3a766')+
        '<text x="54" y="58" fill="#ffe7bc" text-anchor="middle" font-family="Georgia,serif" font-size="40">Aa</text>'+
        '<path d="M31 19H81M31 68H81" stroke="#ffca95" opacity=".66"/>';
    }else if(id==='glow'){
      body=plate('314465 0b1026')+Array.from({length:9},(_,i)=>orb(27+i%3*23,27+Math.floor(i/3)*23,9,i%2?'445674 142140':'ffffec fce36e ff9523')).join('');
    }else body=plate('9be7ca 108472')+orb(50,34,17,'fff3ff f992b8 ff677c')+orb(34,54,17,'ffe9de ffa083 f67377')+orb(66,54,17,'ffe2f2 e775bf f1488a')+orb(50,67,17,'ffe3b2 f99f91 ff6d8d')+orb(50,53,13,'fffed7 ffd63d e5a221');
    return `<svg width="100%" height="100%" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>${defs.join('')}</defs>${body}</svg>`;
  }
  window.leisureApps=Object.fromEntries([
    ['chess','国际象棋',795,585,'Chess 棋类 人机对战 双人',mountChess],
    ['games','游戏中心',756,533,'Game Center 益智 星灯 记忆花园 国际象棋',games],
    ['grapher','Grapher',835,545,'函数图像 数学 曲线 图形计算器',graph],
    ['books','图书',810,586,'Books 阅读 电子书 书签 PDF TXT',books],
    ['dictionary','词典',714,476,'Dictionary 词典 字典 英汉 词库 生词本',(root,initial)=>{dictionary(root);if(initial)root.goto(initial);}],
  ].map(([id,name,width,height,keywords,mount])=>[id,{name,width,height,keywords,mount,icon:()=>leisureIcon(id)}]));
  if(typeof module!=='undefined'&&module.exports){
    module.exports={chessStart,legal,advance,check,position,result,insufficient,opponent,nameOf,
      parseExpression,tickSize,lights,shuffle,textPages,decodeText,highlight,importWords,glossary};
  }
})();
