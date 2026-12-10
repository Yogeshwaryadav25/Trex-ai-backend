

export const buildTree=(files)=>{
    let map={}
    let tree=[]

    files.forEach(file => {
        map[file._id.toString()]={
            ...file.toObject(),
            Children:[]
        }
    });
  files.forEach(file=>{
    const id=file._id.toString()
    if(file.parentId){
        let parent=map[file.parentId.toString()]
        if(parent){
            parent.Children.push(map[id])
        }
    }else{
        tree.push(map[id])
    }
  })
  return tree

}