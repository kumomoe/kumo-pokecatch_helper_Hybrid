(() => {
  'use strict';

  const chapterFields=['name','reg','weather','day'];
  const stepFields=['kind','name','bg','climate','indoor','areas','habitat','wild','trainers','gift','once','id','reward','byStarter','weather','day'];
  const megaFields=['SPOT_RATE','SPOT_GAP','NURSE_EGGS','SHINY_FIRST','TOWER_GEM','RANK_GEMS'];
  const configFields=['MEGA_CHAPTER','WEATHER','NIGHT_DAMAGE'];
  const keyOf=node=>node?.name??node?.value;
  const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'
    ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
  const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));

  function extract(source){
    const tree=window.acorn.parse(source,{ecmaVersion:'latest',sourceType:'module'});
    const owners=new WeakMap(), namespaceGroups=new Map();
    const needed=['Mega','MegaChapters','CONFIG','STORY','HABITATS'];

    function walk(node,scope){
      if(!node?.type)return;
      owners.set(node,scope);
      if(node.type==='VariableDeclarator'&&node.id.type==='Identifier')scope.bindings.set(node.id.name,node.init);
      const left=node.left;
      if(node.type==='AssignmentExpression'&&left?.object?.type==='Identifier'&&needed.includes(left.property?.name)){
        const name=left.object.name;
        if(!namespaceGroups.has(name))namespaceGroups.set(name,new Map());
        namespaceGroups.get(name).set(left.property.name,node.right);
      }
      if(/Function/.test(node.type)){
        const outer=scope;
        scope={outer,bindings:new Map()};
      }
      for(const value of Object.values(node)){
        if(Array.isArray(value))value.forEach(child=>walk(child,scope));
        else if(value&&typeof value==='object')walk(value,scope);
      }
    }
    walk(tree,{bindings:new Map()});
    const [alias,namespaces]=[...namespaceGroups].find(([,group])=>needed.every(name=>group.has(name)))||[];
    if(!namespaces)throw Error('Missing static rule tables');

    function resolve(node){
      if(!node)throw Error('Missing static data');
      if(node.type!=='Identifier')return node;
      for(let scope=owners.get(node);scope;scope=scope.outer){
        if(scope.bindings.has(node.name))return resolve(scope.bindings.get(node.name));
      }
      throw Error('Unknown static identifier '+node.name);
    }
    function record(node){
      node=resolve(node);
      if(node.type==='ObjectExpression')return node;
      const body=node.type==='CallExpression'&&node.callee.body?.body;
      if(Array.isArray(body)){
        const result=body.findLast(item=>item.type==='ReturnStatement');
        if(result)return record(result.argument);
      }
      throw Error('Expected static record');
    }
    function field(node,key){
      return record(node).properties.find(property=>keyOf(property.key)===key)?.value;
    }
    function evaluate(node){
      if(!node||node.type==='Identifier'&&node.name==='undefined')return undefined;
      node=resolve(node);
      switch(node.type){
        case 'Literal': return node.value;
        case 'ArrayExpression': return node.elements.map(evaluate);
        case 'ObjectExpression':
          return Object.fromEntries(node.properties.map(p=>{
            if(p.type!=='Property'||p.computed||p.kind!=='init')throw Error('Unsupported object entry');
            return [keyOf(p.key),evaluate(p.value)];
          }));
        case 'UnaryExpression': {
          const value=evaluate(node.argument);
          if(node.operator==='!')return !value;
          if(node.operator==='-')return -value;
          if(node.operator==='+')return +value;
          if(node.operator==='void')return undefined;
          break;
        }
        case 'MemberExpression': {
          if(node.object.name===alias&&!node.computed)return evaluate(namespaces.get(node.property.name));
          return evaluate(node.object)?.[node.computed?evaluate(node.property):node.property.name];
        }
      }
      throw Error('Unsupported static expression '+node.type);
    }
    const pick=(node,keys)=>Object.fromEntries(keys.map(key=>[key,evaluate(field(node,key))]));
    const array=node=>{
      const list=resolve(node);
      if(list.type!=='ArrayExpression')throw Error('Expected static array');
      return list.elements;
    };
    const mega=namespaces.get('Mega'), config=namespaces.get('CONFIG');
    const drops=evaluate(field(mega,'DROPS'));
    const chapters=array(field(namespaces.get('STORY'),'CHAPTERS')).map(chapter=>[
      pick(chapter,chapterFields),array(field(chapter,'steps')).map(step=>pick(step,stepFields))
    ]);
    const rules=[drops,evaluate(field(mega,'SPOTS')),evaluate(field(namespaces.get('MegaChapters'),'RAIDS')),
      pick(mega,megaFields),pick(config,configFields),chapters,evaluate(field(field(config,'UNDERGROUND'),'MEGA_STONES'))];
    return {rules,chapters,drops,habitats:evaluate(namespaces.get('HABITATS'))};
  }

  function verify(source,candidates){
    const {rules,chapters,drops,habitats}=extract(source);
    const differences=['野外掉率','地点判定','限时事件','Mega 石常量','天气或章节规则','章节地图','地下通道掉落'];
    const reference=window.SpiderMegaRules;
    const changed=differences.filter((_,i)=>!same(rules[i],reference[i]));
    if(changed.length)return changed.join('、')+'与插件规则不同';
    const routes={};
    for(const rule of drops){
      const matches=[];
      chapters.forEach(([chapter,steps],i)=>{
        const region=chapter.reg||'kanto';
        steps.filter(step=>step.kind==='route').forEach((node,step)=>{
          if(!node.wild||rule.at?.length&&!rule.at.some(place=>place===node.name||place===region+':'+node.name))return;
          const pool=habitats[node.habitat||node.name+'|'+(node.areas||[]).join('+')];
          if(!pool?.base)return;
          const weight=Math.max(0,...Object.values(pool).filter(table=>table&&typeof table==='object').map(table=>
            rule.fam.reduce((sum,id)=>sum+(Number(table[id])||0),0)));
          if(weight)matches.push({i,n:node.name,g:node.wild,weight,pool,step});
        });
      });
      for(const key of [].concat(rule.gem))routes[key]=matches;
    }
    return Object.entries(routes).every(([key,entries])=>same(entries,candidates[key]))?'':'野外出没数据与插件规则不同';
  }
  window.SpiderStaticMega={verify};
})();
