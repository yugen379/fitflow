# one-off expander for hand-written keys: "<objectId> <prop> f:v f:v ..." -> KeyedObject XML (cubic 9:1; v suffix ! = overshoot 9:4)
function flush(){ if(cur!=""){ print "            <KeyedObject objectId=\"" cur "\">" body "</KeyedObject>"; body="" } }
/^#/||NF<3{next}
{ if($1!=cur){flush(); cur=$1}
  kp="<KeyedProperty property=\"" $2 "\">"
  for(i=3;i<=NF;i++){split($i,a,":"); v=a[2]; ip="9:1"; if(v ~ /!$/){sub(/!$/,"",v); ip="9:4"} else if(v ~ /\^$/){sub(/\^$/,"",v); ip="9:5"} else if(v ~ /v$/){sub(/v$/,"",v); ip="9:6"}
    kp=kp "<KeyFrameDouble value=\"" v "\" frame=\"" a[1] "\"" (i<NF?" interpolationType=\"cubic\" interpolatorId=\"" ip "\"":"") "/>"}
  body=body kp "</KeyedProperty>" }
END{flush()}
