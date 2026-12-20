import onnx,sys
m=onnx.load(sys.argv[1]);g=m.graph;keep=[]
for n in g.node:
    if n.op_type=='Constant' and len(n.attribute)==1 and n.attribute[0].name=='value':
        t=n.attribute[0].t; t.name=n.output[0]; g.initializer.append(t)
    else: keep.append(n)
del g.node[:]; g.node.extend(keep); onnx.save(m,sys.argv[2])
