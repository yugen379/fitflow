#!/bin/bash
# apply.sh <reaction> : expand acting/<reaction>.k (R = right arm + mirrored left, L = left only, E = both eyes; E lids go to the reactions' own lid nodes 19:11-19:14, job 4) into the react-<reaction> timeline
cd "$(dirname "$0")/.."; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; r=$1; id=$(grep -o -E "<LinearAnimation [^>]*name=\"react-$r\" id=\"[^\"]*\"" scene.rml | grep -o -E 'id="[^"]*"' | cut -d'"' -f2)
awk '
NR==FNR{ if($1 ~ /^[0-9]+:[0-9]+$/) ex[$1" "$2]=1; next }   # explicit lines (e.g. one eye for a wink) win over the E shorthand
$1=="R"{ print $2,$3,substr($0,index($0,$4)); id=$2; sub(/^8:1/,"8:2",id); line="M "id" "$3; for(i=4;i<=NF;i++){split($i,a,":"); v=a[2]; o=""; if(v~/[!^v]$/){o=substr(v,length(v)); v=substr(v,1,length(v)-1)}
   if($2=="8:10") v=sprintf("%.4f",6.2832-v); else v=sprintf("%.4f",-v); line=line" "a[1]":"v o} print line; next}
$1=="L"{ print $2,$3,substr($0,index($0,$4)); next}
$1=="E"{ m["eye"]="7:50 scaleY|7:60 scaleY|7:50 scaleX|7:60 scaleX"; m["lidt"]="19:11 y|19:13 y"; m["lidtr"]="19:11 rotation|19:13 rotation"; m["lidb"]="19:12 y|19:14 y"; m["pup"]="7:56 scaleX|7:56 scaleY|7:66 scaleX|7:66 scaleY";
   n=split(m[$2],t,"|"); rest=substr($0,index($0,$3)); for(j=1;j<=n;j++) if(!(t[j] in ex)) print t[j],rest; next}
{print}' acting/$r.k acting/$r.k > $T/$r.t
awk '$1!="M"' $T/$r.t > $T/$r.x; awk '$1=="M"{sub(/^M /,""); print}' $T/$r.t | while read a b rest; do grep -q "^$a $b " $T/$r.x || echo "$a $b $rest" >> $T/$r.x; done; sort -s -k1,1 $T/$r.x -o $T/$r.x
{ echo "        <LinearAnimation duration=\"${DUR:-300}\" fps=\"60\" name=\"react-$r\" id=\"$id\">"; awk -f acting/keys2xml.awk $T/$r.x; echo "        </LinearAnimation>"; } > $T/$r.rml
s=$(grep -n "<LinearAnimation [^>]*name=\"react-$r\" id=\"$id\"" scene.rml | cut -d: -f1); e=$(awk -v s=$s 'NR>s && /<\/LinearAnimation>/{print NR; exit}' scene.rml)
sed -i "${s},${e}d" scene.rml; sed -i "$((s-1))r $T/$r.rml" scene.rml; echo "react-$r applied"
