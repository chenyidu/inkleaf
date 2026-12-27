const fs = require('fs'),
  path = require('path'),
  res = require('resedit')
module.exports = async ({ appOutDir }) => {
  const file = path.join(appOutDir, 'InkLeaf.exe')
  const exe = res.NtExecutable.from(fs.readFileSync(file), { ignoreCert: true })
  const data = res.NtExecutableResource.from(exe)
  const group = res.Resource.IconGroupEntry.fromEntries(data.entries)[0]
  res.Resource.IconGroupEntry.replaceIconsForResource(
    data.entries,
    group.id,
    group.lang,
    res.Data.IconFile.from(fs.readFileSync('src/ui/icon.ico')).icons.map(
      (i) => i.data,
    ),
  )
  for (const v of res.Resource.VersionInfo.fromEntries(data.entries)) {
    for (const lang of v.getAllLanguagesForStringValues())
      v.setStringValues(lang, {
        ProductName: 'InkLeaf',
        FileDescription: 'InkLeaf Markdown and Text Editor',
        OriginalFilename: 'InkLeaf.exe',
        CompanyName: 'InkLeaf',
        InternalName: 'InkLeaf',
        ProductVersion: require('../../package.json').version,
        FileVersion: require('../../package.json').version,
      })
    v.outputToResourceEntries(data.entries)
  }
  data.outputResource(exe)
  fs.writeFileSync(file, Buffer.from(exe.generate()))
  fs.writeFileSync(
    path.join(__dirname, '../../dist/temp/program-files.nsh'),
    require('./program-files.cjs')(appOutDir),
  )
}
